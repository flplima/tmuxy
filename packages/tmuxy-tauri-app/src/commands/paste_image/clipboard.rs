//! The system clipboard's image, read through GTK on the main thread: its
//! targets first, then the bytes of the first image type a paste takes, as
//! the clipboard's owner encoded them.

use gtk::{gdk, Clipboard, SelectionData};
use tmuxy_core::paste_image::CONTENT_TYPES;
use tokio::sync::oneshot;

type Image = (&'static str, Vec<u8>);

/// The clipboard's image and its type; none when it holds no image of a type
/// a paste takes, or its owner does not answer.
pub(super) async fn image(window: &tauri::WebviewWindow) -> Option<Image> {
    let (sender, receiver) = oneshot::channel();
    window
        .run_on_main_thread(move || {
            let clipboard = Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            clipboard.request_contents(&gdk::Atom::intern("TARGETS"), move |clipboard, targets| {
                let Some(content_type) = first_image_type(targets) else {
                    let _ = sender.send(None);
                    return;
                };
                clipboard.request_contents(&gdk::Atom::intern(content_type), move |_, data| {
                    let _ = sender.send(bytes(data).map(|body| (content_type, body)));
                });
            });
        })
        .ok()?;
    receiver.await.ok().flatten()
}

/// The first of the paste's types the clipboard offers, in their order.
fn first_image_type(targets: &SelectionData) -> Option<&'static str> {
    let offered: Vec<String> = targets
        .targets()?
        .iter()
        .map(|atom| atom.name().to_string())
        .collect();
    CONTENT_TYPES
        .into_iter()
        .find(|content_type| offered.iter().any(|name| name == content_type))
}

/// The selection's bytes; none for an empty one (a refused request).
fn bytes(data: &SelectionData) -> Option<Vec<u8>> {
    (data.length() > 0).then(|| data.data())
}
