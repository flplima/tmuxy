//! `tmuxy skill`: the guide that teaches a program (or a person) tmuxy's CLI,
//! the same text as `.agents/skills/tmuxy/SKILL.md`.

use crate::cli_json::{self, Answer};

pub(crate) const SKILL: &str = include_str!("../../../.agents/skills/tmuxy/SKILL.md");

#[derive(clap::Args, Debug)]
pub struct SkillArgs {
    /// Answer in JSON: `{"ok":true,"output":…}`.
    #[arg(long)]
    json: bool,
}

pub fn run(args: SkillArgs) {
    if args.json {
        Answer::new(true).done(&[("output", cli_json::string(SKILL.trim_end()))], "");
    } else {
        print!("{SKILL}");
    }
}
