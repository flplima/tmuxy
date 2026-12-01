//! The PTY master's bytes into control-mode lines. The kernel hands them
//! over in reads of whatever size it likes, so a line is the same line
//! however its bytes were read (A11 in docs/INVARIANTS.md).

use tokio::io::AsyncBufReadExt;

/// The longest control-mode line kept. tmux writes a pane's output a read at
/// a time, so a real line is a few KiB escaped; one past this is dropped
/// whole rather than buffered without bound.
pub(super) const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

/// `read_until(b'\n')` that keeps at most `max` bytes of a line. A longer
/// line is read to its end and left out: `buf` comes back empty for it.
/// Returns the bytes read, `0` only at EOF.
pub(super) async fn read_line_capped<R>(
    reader: &mut R,
    buf: &mut Vec<u8>,
    max: usize,
) -> std::io::Result<usize>
where
    R: tokio::io::AsyncBufRead + Unpin,
{
    let mut read = 0;
    let mut overflowed = false;
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            break;
        }
        let (chunk, done) = match available.iter().position(|&b| b == b'\n') {
            Some(at) => (&available[..=at], true),
            None => (available, false),
        };
        let len = chunk.len();
        if !overflowed && buf.len() + len <= max {
            buf.extend_from_slice(chunk);
        } else if !overflowed {
            overflowed = true;
            buf.clear();
        }
        reader.consume(len);
        read += len;
        if done {
            break;
        }
    }
    if overflowed {
        tracing::warn!(
            bytes = read,
            "parser task: dropped a control-mode line past the cap"
        );
    }
    Ok(read)
}

/// A line's own bytes: the `\n` that ended it and any `\r` before it
/// (the PTY's own line ending) taken off.
pub(super) fn trim_line_end(buf: &mut Vec<u8>) {
    while buf.last() == Some(&b'\n') || buf.last() == Some(&b'\r') {
        buf.pop();
    }
}

#[cfg(test)]
mod read_line_tests {
    use super::read_line_capped;

    #[tokio::test]
    async fn a_line_past_the_cap_is_dropped_and_the_next_is_read() {
        let input: &[u8] = b"short\n0123456789abcdef\nnext\n";
        let mut reader = tokio::io::BufReader::with_capacity(4, input);
        let mut buf = Vec::new();
        let mut lines = Vec::new();
        loop {
            buf.clear();
            if read_line_capped(&mut reader, &mut buf, 10).await.unwrap() == 0 {
                break;
            }
            lines.push(String::from_utf8(buf.clone()).unwrap());
        }
        assert_eq!(lines, ["short\n", "", "next\n"]);
    }

    /// A reader that hands its bytes over in reads of the given sizes, as a
    /// PTY master does in whatever sizes the kernel likes.
    struct Reads {
        bytes: Vec<u8>,
        sizes: Vec<usize>,
        at: usize,
        read: usize,
    }

    impl tokio::io::AsyncRead for Reads {
        fn poll_read(
            mut self: std::pin::Pin<&mut Self>,
            _: &mut std::task::Context<'_>,
            out: &mut tokio::io::ReadBuf<'_>,
        ) -> std::task::Poll<std::io::Result<()>> {
            let size = self.sizes.get(self.read % self.sizes.len().max(1)).copied();
            let n = size.unwrap_or(usize::MAX).max(1).min(out.remaining());
            let end = (self.at + n).min(self.bytes.len());
            out.put_slice(&self.bytes[self.at..end]);
            self.at = end;
            self.read += 1;
            std::task::Poll::Ready(Ok(()))
        }
    }

    /// Every event the parser reads out of `stream` when the PTY hands it
    /// over in reads of `sizes` through a buffer of `capacity`, as the
    /// parser task reads it (`spawn_parser_task`).
    fn events_of(stream: &[u8], sizes: Vec<usize>, capacity: usize) -> Vec<String> {
        let reads = Reads {
            bytes: stream.to_vec(),
            sizes,
            at: 0,
            read: 0,
        };
        let mut reader = tokio::io::BufReader::with_capacity(capacity, reads);
        let mut parser = crate::control_mode::Parser::new();
        let mut events = Vec::new();
        let mut buf = Vec::new();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        runtime.block_on(async {
            loop {
                buf.clear();
                if read_line_capped(&mut reader, &mut buf, super::MAX_LINE_BYTES)
                    .await
                    .unwrap()
                    == 0
                {
                    break;
                }
                super::trim_line_end(&mut buf);
                events.extend(
                    parser
                        .parse_line(&buf[..])
                        .map(|event| format!("{event:?}")),
                );
            }
        });
        events
    }

    /// tmux's escaping of a pane's bytes on `%output`.
    fn escaped(bytes: &[u8]) -> Vec<u8> {
        bytes
            .iter()
            .flat_map(|&b| match b {
                b if b < b' ' || b == b'\\' => format!("\\{b:03o}").into_bytes(),
                b => vec![b],
            })
            .collect()
    }

    /// One line of a control-mode stream, its ending included: pane output
    /// of any bytes, notifications carrying UTF-8 names, and reply blocks.
    fn stream_line() -> impl proptest::strategy::Strategy<Value = Vec<u8>> {
        use proptest::prelude::*;
        let ending = prop::sample::select(vec![&b"\n"[..], &b"\r\n"[..]]);
        let body = prop_oneof![
            3 => (0u32..4, prop::collection::vec(any::<u8>(), 0..200)).prop_map(|(pane, bytes)| {
                [format!("%output %{pane} ").into_bytes(), escaped(&bytes)].concat()
            }),
            1 => "[a-z語é🙂 ]{0,12}".prop_map(|name| format!("%window-renamed @1 {name}").into_bytes()),
            1 => prop::sample::select(vec![
                "%begin 1700000000 7 1", "%end 1700000000 7 1", "%error 1700000000 7 1",
                "%window-add @3", "%layout-change @1 abcd,80x24,0,0,1 abcd,80x24,0,0,1 *",
                "%session-changed $1 main", "%exit",
            ]).prop_map(|line| line.as_bytes().to_vec()),
            1 => "[^\\n]{0,40}".prop_map(String::into_bytes),
        ];
        (body, ending).prop_map(|(body, ending)| [body, ending.to_vec()].concat())
    }

    proptest::proptest! {
        #![proptest_config(proptest::prelude::ProptestConfig::with_cases(
            std::env::var("TMUXY_FUZZ_CASES").ok().and_then(|n| n.parse().ok()).unwrap_or(48)
        ))]

        /// A11: the events are the same however the PTY's reads cut the
        /// stream, a character or a `\r\n` cut in two included.
        #[test]
        fn the_events_are_the_same_however_the_pty_reads_were_cut(
            lines in proptest::collection::vec(stream_line(), 0..24),
            sizes in proptest::collection::vec(1usize..64, 1..8),
            capacity in 1usize..64,
        ) {
            let stream = lines.concat();
            let whole = events_of(&stream, vec![stream.len().max(1)], stream.len().max(1));
            proptest::prop_assert_eq!(&whole, &events_of(&stream, sizes, capacity));
            proptest::prop_assert_eq!(&whole, &events_of(&stream, vec![1], 1));
        }
    }

    /// A11 against real tmux: every recorded transcript (tests/corpus, by
    /// bin/record-tmux-corpus) reads as the same events at every read size.
    #[test]
    fn each_recorded_transcript_reads_the_same_at_any_read_size() {
        let corpus = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/corpus");
        for dir in std::fs::read_dir(corpus)
            .unwrap()
            .map(|entry| entry.unwrap().path())
        {
            if !dir.is_dir() {
                continue;
            }
            let stream = std::fs::read(dir.join("control-mode.out")).unwrap();
            let whole = events_of(&stream, vec![stream.len()], stream.len());
            assert!(
                whole.len() > 20,
                "{}: {} events",
                dir.display(),
                whole.len()
            );
            for size in (1..=17).chain([64, 4095, 4096]) {
                for capacity in [1, 3, 8192] {
                    let read = events_of(&stream, vec![size], capacity);
                    assert!(
                        read == whole,
                        "{}: reads of {size} through {capacity}",
                        dir.display()
                    );
                }
            }
        }
    }
}
