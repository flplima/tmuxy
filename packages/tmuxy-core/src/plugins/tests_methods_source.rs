use super::methods;
use super::registry::Registry;
use super::tests::scratch;
use super::tests_methods::{call, facts, install, page};

#[test]
fn a_run_gets_the_file_an_opener_opened_only_when_the_pane_has_one() {
    let base = scratch("methods-source");
    let (dirs, link) = install(
        &base,
        &[("rename", "echo \"source=${TMUXY_PAGE_SOURCE-unset}\"")],
    );
    let registry = Registry::load(&dirs).unwrap();
    let shown = page(&link);
    let run = |source: &str| {
        let mut f = facts("%7", &shown, "");
        f.source = source;
        methods::call(&dirs, &registry, &call(f, "rename", "{\"name\":\"a\"}"))
            .unwrap()
            .stdout
    };
    assert_eq!(run("/tmp/a b/rows.csv"), "source=/tmp/a b/rows.csv\n");
    assert_eq!(run(""), "source=unset\n");
    assert_eq!(run("rows.csv"), "source=unset\n", "a relative path is none");
}
