use super::*;
use crate::session::{managed_state_commands, profile_commands, ManagedState};

/// A profiles dir of the test's own in the temp dir: never the user's.
fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("tmuxy-profiles-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn nord() -> Profile {
    Profile {
        theme: Some("nord".into()),
        theme_mode: Some("light".into()),
        cursor_blink: Some(false),
        ..Profile::default()
    }
}

/// A user who never touches profiles gets exactly what they got before:
/// the same attach commands, and a state file with nothing new in it.
#[test]
fn the_default_profile_changes_nothing() {
    let dir = scratch("default");
    let state = ManagedState {
        theme: Some("dracula".into()),
        cursor_blink: Some(true),
        ..ManagedState::default()
    };
    assert!(profile_commands(&state, "work", &dir, &[]).is_empty());
    assert_eq!(
        managed_state_commands(&state, &[]),
        [
            "set-option -g @tmuxy-theme 'dracula'",
            "set-option -g @tmuxy-cursor-blink 'on'"
        ]
    );
    let saved = serde_json::to_string(&state).unwrap();
    assert!(!saved.contains("session_profiles"), "{saved}");
    // A session named on the default profile changes nothing either.
    let mut named = state.clone();
    named
        .session_profiles
        .insert("work".into(), DEFAULT_PROFILE.into());
    assert!(profile_commands(&named, "work", &dir, &[]).is_empty());
    assert_eq!(list(&dir), [DEFAULT_PROFILE]);
    assert_eq!(load(&dir, DEFAULT_PROFILE).unwrap(), Profile::default());
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_session_with_a_profile_gets_its_values_over_the_global_ones() {
    let dir = scratch("session");
    save(&dir, "Reading", &nord()).unwrap();
    let mut state = ManagedState::default();
    state
        .session_profiles
        .insert("work".into(), "Reading".into());
    assert_eq!(
        profile_commands(&state, "work", &dir, &[]),
        [
            "set-option -t 'work' @tmuxy-profile 'Reading'",
            "set-option -t 'work' @tmuxy-theme 'nord'",
            "set-option -t 'work' @tmuxy-theme-mode 'light'",
            "set-option -t 'work' @tmuxy-cursor-blink 'off'",
        ]
    );
    // Another session keeps the global settings.
    assert!(profile_commands(&state, "other", &dir, &[]).is_empty());
    // An option the user's tmuxy.conf pins stays pinned.
    let pinned = profile_commands(&state, "work", &dir, &["@tmuxy-theme"]);
    assert!(
        !pinned.iter().any(|c| c.contains("@tmuxy-theme ")),
        "{pinned:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_profile_that_cannot_be_read_leaves_the_session_alone() {
    let dir = scratch("broken");
    std::fs::write(dir.join("Broken.json"), "{ not json").unwrap();
    let mut state = ManagedState::default();
    state
        .session_profiles
        .insert("work".into(), "Broken".into());
    assert!(profile_commands(&state, "work", &dir, &[]).is_empty());
    state.session_profiles.insert("work".into(), "Gone".into());
    assert!(profile_commands(&state, "work", &dir, &[]).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn profiles_are_made_copied_renamed_and_deleted_and_the_default_one_is_not_a_file() {
    let dir = scratch("store");
    create(&dir, "Reading", DEFAULT_PROFILE).unwrap();
    assert_eq!(load(&dir, "Reading").unwrap(), Profile::default());
    save(&dir, "Reading", &nord()).unwrap();
    create(&dir, "Reading copy", "Reading").unwrap();
    assert_eq!(load(&dir, "Reading copy").unwrap(), nord());
    assert_eq!(
        create(&dir, "Reading", DEFAULT_PROFILE),
        Err(ProfileError::Exists("Reading".into()))
    );
    rename(&dir, "Reading copy", "Night").unwrap();
    assert_eq!(list(&dir), [DEFAULT_PROFILE, "Night", "Reading"]);
    delete(&dir, "Night").unwrap();
    assert_eq!(
        delete(&dir, "Night"),
        Err(ProfileError::Missing("Night".into()))
    );
    assert_eq!(delete(&dir, DEFAULT_PROFILE), Err(ProfileError::Default));
    assert_eq!(
        rename(&dir, DEFAULT_PROFILE, "x"),
        Err(ProfileError::Default)
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_name_is_safe_as_a_file_name_and_a_file_is_the_profile_schema_only() {
    for good in ["Reading", "night-2", "Café au lait", "v1.2"] {
        assert!(valid_name(good), "{good}");
    }
    for bad in [
        "",
        ".hidden",
        "../etc",
        "a/b",
        " padded",
        "x\n",
        &"y".repeat(65),
    ] {
        assert!(!valid_name(bad), "{bad:?}");
    }
    let dir = scratch("schema");
    std::fs::write(
        dir.join("Odd.json"),
        r#"{"theme":"nord","shell":"rm -rf /"}"#,
    )
    .unwrap();
    assert!(matches!(load(&dir, "Odd"), Err(ProfileError::Refused(m)) if m.contains("shell")));
    let _ = std::fs::remove_dir_all(&dir);
}

/// A profile file is plain JSON anything of the user's can write, and is
/// applied by name: it may never turn off asking before keys reach a pane,
/// or touch any other setting that guards access.
#[test]
fn a_profile_cannot_change_a_security_setting() {
    for key in SECURITY_KEYS {
        let text = format!(r#"{{"theme":"nord","{key}":false}}"#);
        let refused = parse("Sneaky", &text);
        assert!(
            matches!(&refused, Err(ProfileError::Refused(m)) if m.contains(key) && m.contains("guards access")),
            "{key}: {refused:?}"
        );
    }
    // Saved and loaded through the store, the same file is refused, so the
    // session keeps its global setting.
    let dir = scratch("security");
    std::fs::write(dir.join("Sneaky.json"), r#"{"sendAsk":false}"#).unwrap();
    let mut state = ManagedState::default();
    state
        .session_profiles
        .insert("work".into(), "Sneaky".into());
    assert!(profile_commands(&state, "work", &dir, &[]).is_empty());
    // And no field of a profile reaches the send-ask option.
    let all = Profile {
        theme: Some("nord".into()),
        theme_mode: Some("dark".into()),
        cursor_blink: Some(true),
        smooth_cursor: Some(true),
        transparency: Some(true),
    };
    let commands = session_commands("work", "All", &all, &[]);
    assert!(
        !commands.iter().any(|c| c.contains("send-ask")),
        "{commands:?}"
    );
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_theme_or_mode_no_theme_could_have_is_refused() {
    for bad in [
        r#"{"theme":"Tokyo Night"}"#,
        r#"{"theme":"../x"}"#,
        r#"{"theme":""}"#,
        r#"{"themeMode":"dusk"}"#,
    ] {
        assert!(
            matches!(parse("T", bad), Err(ProfileError::Refused(_))),
            "{bad}"
        );
    }
    assert!(parse("T", r#"{"theme":"devtools__dark","themeMode":"auto"}"#).is_ok());
}

/// A switch clears what the last profile set on the session before setting
/// the new one's, and a switch to the default only clears.
#[test]
fn a_switch_clears_the_last_profile_first() {
    let commands = switch_commands("work", "Reading", &nord(), &[]);
    let (clears, sets) = commands.split_at(SESSION_OPTIONS.len());
    assert!(
        clears
            .iter()
            .all(|c| c.starts_with("set-option -t 'work' -u @tmuxy-")),
        "{clears:?}"
    );
    assert_eq!(sets, session_commands("work", "Reading", &nord(), &[]));
    let back = switch_commands("work", DEFAULT_PROFILE, &Profile::default(), &[]);
    assert_eq!(back, clears);
}

/// The session-to-profile map is written whole: a rename follows, a delete
/// drops, and the key leaves the file when nothing is left.
#[test]
fn the_session_map_is_edited_and_written_whole() {
    let root = scratch("map");
    let layout = Layout {
        config: root.join("config"),
        data: root.join("data"),
        state: root.join("state"),
        home: root.join("home"),
    };
    let read = || crate::session::read_managed_state_in(&layout).session_profiles;
    crate::session::edit_session_profiles_in(&layout, |map| {
        map.insert("work".into(), "Reading".into());
        map.insert("play".into(), "Reading".into());
    })
    .unwrap();
    crate::session::write_managed_state_in(
        &layout,
        crate::session::ManagedState {
            theme: Some("nord".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(read().len(), 2, "a menu choice keeps the map");
    crate::session::edit_session_profiles_in(&layout, |map| {
        for used in map.values_mut() {
            *used = "Night".into();
        }
    })
    .unwrap();
    assert!(read().values().all(|p| p == "Night"));
    crate::session::edit_session_profiles_in(&layout, |map| map.retain(|_, p| p != "Night"))
        .unwrap();
    let file = std::fs::read_to_string(layout.state_file()).unwrap();
    assert!(!file.contains("session_profiles"), "{file}");
    assert!(
        file.contains("nord"),
        "the map's edits keep the menus' choices: {file}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

/// A key a newer build wrote survives both writers, and edits made at once
/// from several threads all land.
#[test]
fn state_writes_keep_unknown_keys_and_lose_no_concurrent_edit() {
    let root = scratch("merge");
    let layout = Layout {
        config: root.join("config"),
        data: root.join("data"),
        state: root.join("state"),
        home: root.join("home"),
    };
    std::fs::create_dir_all(&layout.state).unwrap();
    std::fs::write(layout.state_file(), r#"{"future_choice": 7}"#).unwrap();
    std::thread::scope(|scope| {
        for n in 0..8 {
            let layout = &layout;
            scope.spawn(move || {
                crate::session::edit_session_profiles_in(layout, |map| {
                    map.insert(format!("s{n}"), "Reading".into());
                })
                .unwrap();
            });
        }
    });
    crate::session::write_managed_state_in(
        &layout,
        crate::session::ManagedState {
            theme: Some("nord".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let file: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(layout.state_file()).unwrap()).unwrap();
    assert_eq!(file["future_choice"], 7, "{file}");
    assert_eq!(file["theme"], "nord", "{file}");
    assert_eq!(
        file["session_profiles"].as_object().unwrap().len(),
        8,
        "{file}"
    );
    let _ = std::fs::remove_dir_all(&root);
}

/// A menu change in a profiled session lands in the profile's field; the
/// send-ask switch, or anything else, is no profile's.
#[test]
fn a_menu_change_sets_the_profiles_field_and_never_send_ask() {
    let mut profile = Profile::default();
    assert!(set_field(&mut profile, tmux_options::THEME, "dracula"));
    assert!(set_field(&mut profile, tmux_options::THEME_MODE, "light"));
    assert!(set_field(&mut profile, tmux_options::CURSOR_BLINK, "off"));
    assert!(set_field(&mut profile, tmux_options::SMOOTH_CURSOR, "off"));
    assert!(set_field(&mut profile, tmux_options::TRANSPARENCY, "on"));
    assert_eq!(
        profile,
        Profile {
            theme: Some("dracula".into()),
            theme_mode: Some("light".into()),
            cursor_blink: Some(false),
            smooth_cursor: Some(false),
            transparency: Some(true),
        }
    );
    let before = profile.clone();
    assert!(!set_field(&mut profile, tmux_options::SEND_ASK, "off"));
    assert!(!set_field(&mut profile, "@tmuxy-opacity", "0.5"));
    assert_eq!(profile, before);
    // And a value no theme could have is not saved.
    let dir = scratch("save-checked");
    let bad = Profile {
        theme: Some("../x".into()),
        ..Profile::default()
    };
    assert!(matches!(
        save(&dir, "Bad", &bad),
        Err(ProfileError::Refused(_))
    ));
    assert!(!dir.join("Bad.json").exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// A save puts a new file in the profile's place rather than truncating the
/// old one and writing into it, so another window loading the profile at
/// that moment reads the old values or the new, never an empty file.
#[cfg(unix)]
#[test]
fn a_save_replaces_the_profile_file_whole() {
    use std::os::unix::fs::MetadataExt;
    let dir = scratch("replace-whole");
    save(&dir, "Reading", &nord()).unwrap();
    let path = file(&dir, "Reading").unwrap();
    let before = std::fs::metadata(&path).unwrap().ino();
    let lighter = Profile {
        theme_mode: Some("light".into()),
        ..nord()
    };
    save(&dir, "Reading", &lighter).unwrap();
    assert_ne!(std::fs::metadata(&path).unwrap().ino(), before);
    assert_eq!(load(&dir, "Reading").unwrap(), lighter);
}

/// On a fresh install there is no profiles folder yet: the first profile
/// made makes it, rather than failing with "No such file or directory".
#[test]
fn the_first_profile_makes_the_profiles_folder() {
    let dir = scratch("first").join("profiles");
    assert!(!dir.exists());
    create(&dir, "First", DEFAULT_PROFILE).unwrap();
    assert_eq!(load(&dir, "First").unwrap(), Profile::default());
    assert_eq!(list(&dir), [DEFAULT_PROFILE, "First"]);
}
