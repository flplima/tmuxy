use super::data::*;
use super::PreviewData;
use crate::{ErrorKind, PaneId};
use std::path::{Path, PathBuf};

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("tmuxy-preview-data-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn write(&self, relative: &str, bytes: &[u8]) -> PathBuf {
        let path = self.0.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, bytes).unwrap();
        path
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn invalid(path: &Path) -> crate::CommandError {
    let err = read_data(path).unwrap_err();
    assert_eq!(err.kind, ErrorKind::Invalid, "{err:?}");
    err
}

#[test]
fn the_data_authorisation_is_asked_of_the_panes_own_options() {
    let pane = PaneId::parse("%12").unwrap();
    assert_eq!(
        data_query(&pane),
        "display-message -p -t %12 '#{@tmuxy-pane-widget}' ; \
         display-message -p -t %12 '#{@tmuxy-pane-preview}' ; \
         display-message -p -t %12 '#{@tmuxy-pane-preview-data}'"
    );
}

#[test]
fn a_preview_of_a_page_with_an_absolute_json_file_has_a_data_file() {
    for answer in [
        "preview\n/tmp/a.html\n/tmp/state.json\n",
        "preview\n/tmp/a.HTML\n/var/lib/State.JSON\n",
    ] {
        assert!(parse_data_authorisation(answer).is_ok(), "{answer:?}");
    }
    assert_eq!(
        parse_data_authorisation("preview\n/tmp/a.html\n/x/y.json\n").unwrap(),
        PathBuf::from("/x/y.json")
    );
}

#[test]
fn anything_else_has_no_data_file() {
    for answer in [
        // Not a preview, or no document.
        "tree\n/tmp/a.html\n/tmp/s.json\n",
        "\n\n\n",
        "preview\n\n/tmp/s.json\n",
        // A relative document.
        "preview\na.html\n/tmp/s.json\n",
        // A markdown document, or a file that is not a page.
        "preview\n/tmp/a.md\n/tmp/s.json\n",
        "preview\n/tmp/a.json\n/tmp/s.json\n",
        // No data option, a relative one, one not named .json.
        "preview\n/tmp/a.html\n\n",
        "preview\n/tmp/a.html\n",
        "preview\n/tmp/a.html\ns.json\n",
        "preview\n/tmp/a.html\n/tmp/s.txt\n",
        "preview\n/tmp/a.html\n/tmp/s\n",
        "preview\n/tmp/a.html\n/tmp/json\n",
    ] {
        assert_eq!(
            parse_data_authorisation(answer).unwrap_err().kind,
            ErrorKind::Forbidden,
            "{answer:?}"
        );
    }
}

#[test]
fn the_data_file_comes_back_as_written() {
    let folder = Folder::new("text");
    let text = "{ \"nome\":  \"São Paulo\",\n  \"temp\": [21, 22.50], \"ok\": true }\n";
    let path = folder.write("state.json", text.as_bytes());
    assert_eq!(read_data(&path).unwrap(), PreviewData { json: text.into() });
}

#[test]
fn a_data_file_may_live_outside_the_documents_folder_or_under_a_hidden_name() {
    let folder = Folder::new("anywhere");
    let hidden = folder.write(".cache/deep/state.json", b"[1]");
    assert_eq!(read_data(&hidden).unwrap().json, "[1]");
    let up = folder.write("a/b/../../out.json", b"{}");
    assert_eq!(read_data(&up).unwrap().json, "{}");
}

#[test]
fn a_missing_file_is_invalid() {
    let folder = Folder::new("missing");
    let err = invalid(&folder.0.join("nope.json"));
    assert!(err.error.contains("nope.json"), "{err}");
}

#[test]
fn a_file_over_a_mebibyte_is_invalid_and_one_of_exactly_a_mebibyte_is_read() {
    let folder = Folder::new("size");
    let pad = |len: usize| {
        let mut text = String::from("\"");
        text.push_str(&"a".repeat(len - 2));
        text.push('"');
        text
    };
    let exact = pad(MAX_DATA_BYTES as usize);
    let path = folder.write("exact.json", exact.as_bytes());
    assert_eq!(read_data(&path).unwrap().json.len() as u64, MAX_DATA_BYTES);

    let over = pad(MAX_DATA_BYTES as usize + 1);
    let path = folder.write("over.json", over.as_bytes());
    let err = invalid(&path);
    assert!(err.error.contains("larger than"), "{err}");
}

#[test]
fn bytes_that_are_not_utf8_or_not_json_or_empty_are_invalid() {
    let folder = Folder::new("content");
    let latin1 = folder.write("latin1.json", b"{\"a\": \"caf\xe9\"}");
    assert!(invalid(&latin1).error.contains("not UTF-8"));

    let broken = folder.write("broken.json", b"{\"a\": 1,\n  \"b\": }");
    let err = invalid(&broken);
    assert!(err.error.contains("broken.json"), "{err}");
    assert!(err.error.contains("not JSON"), "{err}");
    assert!(err.error.contains("line 2"), "{err}");

    let empty = folder.write("empty.json", b"");
    assert!(invalid(&empty).error.contains("not JSON"));
}

#[test]
fn a_directory_is_invalid() {
    let folder = Folder::new("dir");
    folder.write("state.json/x", b"1");
    assert!(invalid(&folder.0.join("state.json"))
        .error
        .contains("not a regular file"));
}

#[cfg(unix)]
#[test]
fn a_symlink_is_invalid_and_a_fifo_never_blocks_the_read() {
    let folder = Folder::new("unix");
    let real = folder.write("real.json", b"{}");
    let link = folder.0.join("link.json");
    std::os::unix::fs::symlink(&real, &link).unwrap();
    assert!(invalid(&link).error.contains("not a regular file"));

    let fifo = folder.0.join("pipe.json");
    let c_path = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
    assert_eq!(unsafe { libc::mkfifo(c_path.as_ptr(), 0o600) }, 0);
    assert!(invalid(&fifo).error.contains("not a regular file"));
}
