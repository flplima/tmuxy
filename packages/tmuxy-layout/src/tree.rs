//! tmux's layout as a tree. tmux describes a window as `checksum,WxH,X,Y`
//! followed by a pane id (a leaf), `[…]` (cells stacked top to bottom) or
//! `{…}` (cells side by side). `select-layout` accepts the same string back,
//! checksum included, so a window is reshaped precisely by editing the tree
//! and serialising it again.

/// A cell of a window's layout: a pane, or cells beside or above each other
/// with one line of border between two.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Node {
    Leaf {
        w: u32,
        h: u32,
        x: u32,
        y: u32,
        pane: u32,
    },
    Split {
        w: u32,
        h: u32,
        x: u32,
        y: u32,
        /// `[`: children stacked top to bottom. `{`: side by side.
        vertical: bool,
        children: Vec<Node>,
    },
}

impl Node {
    pub fn w(&self) -> u32 {
        match self {
            Node::Leaf { w, .. } | Node::Split { w, .. } => *w,
        }
    }
    pub fn h(&self) -> u32 {
        match self {
            Node::Leaf { h, .. } | Node::Split { h, .. } => *h,
        }
    }

    /// The smallest height this cell can take: one row per stacked pane plus
    /// the border rows between them.
    pub fn min_height(&self) -> u32 {
        match self {
            Node::Leaf { .. } => 1,
            Node::Split {
                vertical, children, ..
            } => {
                if *vertical {
                    children.iter().map(Node::min_height).sum::<u32>()
                        + children.len().saturating_sub(1) as u32
                } else {
                    children.iter().map(Node::min_height).max().unwrap_or(1)
                }
            }
        }
    }

    /// The panes, in the order the cells come.
    pub fn panes(&self) -> Vec<u32> {
        match self {
            Node::Leaf { pane, .. } => vec![*pane],
            Node::Split { children, .. } => children.iter().flat_map(Node::panes).collect(),
        }
    }

    /// Whether the cells fill the box exactly, one line of border between
    /// two: what `select-layout` takes without mending.
    pub fn is_sound(&self) -> bool {
        let Node::Split {
            w,
            h,
            x,
            y,
            vertical,
            children,
        } = self
        else {
            return self.w() > 0 && self.h() > 0;
        };
        let (mut cx, mut cy) = (*x, *y);
        for child in children {
            let across = if *vertical {
                child.w() == *w
            } else {
                child.h() == *h
            };
            if !across || child.at() != (cx, cy) || !child.is_sound() {
                return false;
            }
            if *vertical {
                cy = cy.saturating_add(child.h()).saturating_add(1);
            } else {
                cx = cx.saturating_add(child.w()).saturating_add(1);
            }
        }
        let end = if *vertical { (*x, cy) } else { (cx, *y) };
        let full = if *vertical {
            (*x, y.saturating_add(*h).saturating_add(1))
        } else {
            (x.saturating_add(*w).saturating_add(1), *y)
        };
        children.len() > 1 && end == full
    }

    /// Its left column and top row.
    pub fn at(&self) -> (u32, u32) {
        match self {
            Node::Leaf { x, y, .. } | Node::Split { x, y, .. } => (*x, *y),
        }
    }

    pub fn contains_pane(&self, pane: u32) -> bool {
        match self {
            Node::Leaf { pane: p, .. } => *p == pane,
            Node::Split { children, .. } => children.iter().any(|c| c.contains_pane(pane)),
        }
    }

    /// Give this cell a new box, scaling nested stacks proportionally and
    /// keeping every invariant `select-layout` checks: stacked heights plus
    /// borders equal the parent's, side-by-side widths likewise.
    pub fn fit(&mut self, w: u32, h: u32, x: u32, y: u32) {
        match self {
            Node::Leaf {
                w: cw,
                h: ch,
                x: cx,
                y: cy,
                ..
            } => {
                *cw = w;
                *ch = h;
                *cx = x;
                *cy = y;
            }
            Node::Split {
                w: cw,
                h: ch,
                x: cx,
                y: cy,
                vertical,
                children,
            } => {
                *cw = w;
                *ch = h;
                *cx = x;
                *cy = y;
                let n = children.len() as u32;
                if *vertical {
                    let sizes = distribute(
                        children.iter().map(Node::h).collect(),
                        children.iter().map(Node::min_height).collect(),
                        h.saturating_sub(n.saturating_sub(1)),
                    );
                    let mut cy = y;
                    for (child, size) in children.iter_mut().zip(sizes) {
                        child.fit(w, size, x, cy);
                        cy += size + 1;
                    }
                } else {
                    let sizes = distribute(
                        children.iter().map(Node::w).collect(),
                        vec![1; children.len()],
                        w.saturating_sub(n.saturating_sub(1)),
                    );
                    let mut cx = x;
                    for (child, size) in children.iter_mut().zip(sizes) {
                        child.fit(size, h, cx, y);
                        cx += size + 1;
                    }
                }
            }
        }
    }
}

fn distribute(current: Vec<u32>, mins: Vec<u32>, total: u32) -> Vec<u32> {
    let n = current.len();
    if n == 0 {
        return Vec::new();
    }
    let sum: u32 = current.iter().sum::<u32>().max(1);
    let mut out: Vec<u32> = current
        .iter()
        .map(|c| ((*c as u64 * total as u64) / sum as u64) as u32)
        .zip(&mins)
        .map(|(v, m)| v.max(*m))
        .collect();
    let used: u32 = out.iter().sum();
    if used < total {
        out[n - 1] += total - used;
    } else if used > total {
        let mut excess = used - total;
        for i in (0..n).rev() {
            let room = out[i].saturating_sub(mins[i]);
            let cut = room.min(excess);
            out[i] -= cut;
            excess -= cut;
            if excess == 0 {
                break;
            }
        }
    }
    out
}

/// tmux's layout checksum (`layout_checksum` in layout-custom.c).
pub fn checksum(body: &str) -> u16 {
    let mut csum: u16 = 0;
    for b in body.bytes() {
        csum = (csum >> 1).wrapping_add((csum & 1) << 15);
        csum = csum.wrapping_add(b as u16);
    }
    csum
}

/// Parse a layout string, with or without its checksum prefix.
pub fn parse(layout: &str) -> Option<Node> {
    let body = match layout.split_once(',') {
        Some((head, rest)) if head.len() == 4 && head.bytes().all(|b| b.is_ascii_hexdigit()) => {
            rest
        }
        _ => layout,
    };
    let bytes = body.as_bytes();
    let mut i = 0;
    let node = parse_cell(bytes, &mut i)?;
    (i == bytes.len()).then_some(node)
}

fn parse_num(bytes: &[u8], i: &mut usize) -> Option<u32> {
    let start = *i;
    while *i < bytes.len() && bytes[*i].is_ascii_digit() {
        *i += 1;
    }
    std::str::from_utf8(&bytes[start..*i]).ok()?.parse().ok()
}

fn expect(bytes: &[u8], i: &mut usize, c: u8) -> Option<()> {
    if bytes.get(*i) == Some(&c) {
        *i += 1;
        Some(())
    } else {
        None
    }
}

fn parse_cell(bytes: &[u8], i: &mut usize) -> Option<Node> {
    let w = parse_num(bytes, i)?;
    expect(bytes, i, b'x')?;
    let h = parse_num(bytes, i)?;
    expect(bytes, i, b',')?;
    let x = parse_num(bytes, i)?;
    expect(bytes, i, b',')?;
    let y = parse_num(bytes, i)?;
    match bytes.get(*i) {
        Some(b',') => {
            *i += 1;
            let pane = parse_num(bytes, i)?;
            Some(Node::Leaf { w, h, x, y, pane })
        }
        Some(&open @ (b'[' | b'{')) => {
            *i += 1;
            let close = if open == b'[' { b']' } else { b'}' };
            let mut children = Vec::new();
            loop {
                children.push(parse_cell(bytes, i)?);
                match bytes.get(*i) {
                    Some(b',') => *i += 1,
                    Some(&c) if c == close => {
                        *i += 1;
                        break;
                    }
                    _ => return None,
                }
            }
            Some(Node::Split {
                w,
                h,
                x,
                y,
                vertical: open == b'[',
                children,
            })
        }
        _ => None,
    }
}

fn serialize_body(node: &Node, out: &mut String) {
    match node {
        Node::Leaf { w, h, x, y, pane } => out.push_str(&format!("{w}x{h},{x},{y},{pane}")),
        Node::Split {
            w,
            h,
            x,
            y,
            vertical,
            children,
        } => {
            out.push_str(&format!("{w}x{h},{x},{y}"));
            out.push(if *vertical { '[' } else { '{' });
            for (k, child) in children.iter().enumerate() {
                if k > 0 {
                    out.push(',');
                }
                serialize_body(child, out);
            }
            out.push(if *vertical { ']' } else { '}' });
        }
    }
}

/// The layout string `select-layout` accepts: checksum, then the tree.
pub fn serialize(node: &Node) -> String {
    let mut body = String::new();
    serialize_body(node, &mut body);
    format!("{:04x},{}", checksum(&body), body)
}
