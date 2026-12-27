use super::*;
use crate::ErrorKind;

struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let dir =
            std::env::temp_dir().join(format!("tmuxy-page-capture-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }

    fn write(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.0.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn facts<'a>(widget: &'a str, preview: &'a str, data: &'a str) -> PaneFacts<'a> {
    PaneFacts {
        pane: "%1",
        socket: "/tmp/tmux-1000/default",
        widget,
        preview,
        data,
        source: "",
    }
}

fn read(widget: &str, preview: &Path, data: &str) -> Result<Option<PageCapture>, CommandError> {
    read_page(&facts(widget, &preview.to_string_lossy(), data))
}

#[test]
fn a_markdown_page_is_its_file_as_written() {
    let dir = Folder::new("markdown");
    let file = dir.write("report.md", b"# Report\n\n<b>bold</b> *text*\n");
    let page = read("preview", &file, "").unwrap().unwrap();
    assert_eq!(page.file, file);
    assert_eq!(page.kind, "markdown");
    assert_eq!(page.text, "# Report\n\n<b>bold</b> *text*\n");
    assert_eq!(page.data_file, None);
    assert_eq!(page.data, None);
}

#[test]
fn an_html_page_has_its_data_files_value() {
    let dir = Folder::new("html");
    let file = dir.write("board.html", b"<h1 id=t></h1><script>draw()</script>");
    let data = dir.write("board.json", br#"{"cards":[1,2],"name":"Roadmap"}"#);
    let page = read("preview", &file, &data.to_string_lossy())
        .unwrap()
        .unwrap();
    assert_eq!(page.kind, "html");
    assert_eq!(page.text, "<h1 id=t></h1><script>draw()</script>");
    assert_eq!(page.data_file, Some(data));
    assert_eq!(
        page.data,
        Some(serde_json::json!({"cards": [1, 2], "name": "Roadmap"}))
    );
}

#[test]
fn a_page_an_opener_opened_names_the_file_it_shows() {
    let dir = Folder::new("source");
    let file = dir.write("viewer.html", b"<h1>viewer</h1>");
    let shown = file.to_string_lossy();
    let mut f = facts("preview", &shown, "");
    f.source = "/x/rows.csv";
    let page = read_page(&f).unwrap().unwrap();
    assert_eq!(page.file, file);
    assert_eq!(page.source, Some(PathBuf::from("/x/rows.csv")));
    f.source = "rows.csv";
    assert_eq!(read_page(&f).unwrap().unwrap().source, None);
    assert_eq!(read("preview", &file, "").unwrap().unwrap().source, None);
}

#[test]
fn a_data_file_that_cannot_be_read_names_its_path_and_gives_no_value() {
    let dir = Folder::new("baddata");
    let file = dir.write("board.html", b"<p>x</p>");
    let not_json = dir.write("notes.json", b"not json {");
    let too_large = dir.write(
        "big.json",
        &vec![b' '; super::super::MAX_DATA_BYTES as usize + 1],
    );
    let missing = dir.0.join("gone.json");
    for data in [not_json, too_large, missing] {
        let page = read("preview", &file, &data.to_string_lossy())
            .unwrap()
            .unwrap();
        assert_eq!(page.text, "<p>x</p>");
        assert_eq!(page.data_file, Some(data));
        assert_eq!(page.data, None);
    }
}

#[test]
fn a_data_file_is_only_for_a_page_and_only_an_absolute_json_file() {
    let dir = Folder::new("datarules");
    let html = dir.write("a.html", b"<p>x</p>");
    let markdown = dir.write("a.md", b"x");
    let data = dir.write("a.json", b"1");
    let page = read("preview", &markdown, &data.to_string_lossy())
        .unwrap()
        .unwrap();
    assert_eq!((page.data_file, page.data), (None, None));
    for data in ["a.json", "/etc/hostname"] {
        let page = read("preview", &html, data).unwrap().unwrap();
        assert_eq!((page.data_file, page.data), (None, None), "{data}");
    }
}

#[test]
fn a_terminal_and_an_ended_preview_are_not_pages() {
    let dir = Folder::new("terminal");
    let file = dir.write("a.md", b"x");
    assert_eq!(read("", &file, "").unwrap(), None);
    assert_eq!(read("other", &file, "").unwrap(), None);
    assert_eq!(read_page(&facts("preview", "", "")).unwrap(), None);
    assert_eq!(read_page(&facts("preview", "a.md", "")).unwrap(), None);
    assert_eq!(page_file("preview", "/tmp/a.md"), Some("/tmp/a.md".into()));
    assert_eq!(page_file("", "/tmp/a.md"), None);
}

#[test]
fn a_document_the_preview_could_not_show_is_refused() {
    let dir = Folder::new("refused");
    let text = dir.write("secret.txt", b"secret");
    let target = dir.write("real.md", b"real");
    let link = dir.0.join("link.md");
    std::os::unix::fs::symlink(&target, &link).unwrap();
    let missing = dir.0.join("gone.md");
    let folder = dir.0.join("folder.md");
    std::fs::create_dir(&folder).unwrap();
    let large = dir.write(
        "large.md",
        &vec![b'a'; super::super::MAX_DOCUMENT_BYTES as usize + 1],
    );
    for (file, kind) in [
        (text, ErrorKind::Forbidden),
        (link, ErrorKind::Forbidden),
        (missing, ErrorKind::Invalid),
        (folder, ErrorKind::Invalid),
        (large, ErrorKind::Invalid),
    ] {
        let err = read("preview", &file, "").unwrap_err();
        assert_eq!(err.kind, kind, "{}: {err:?}", file.display());
    }
}
