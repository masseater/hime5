const BLOCK: usize = 64;
const LANE: usize = 8;
const TOP_BITS: u64 = 0x0102_0408_1020_4080;

pub struct Stops<'text> {
    text: &'text [u8],
    base: usize,
    mask: u64,
}

fn stops_in(block: &[u8; BLOCK]) -> u64 {
    let mut found = [0_u8; BLOCK];
    for (found, &byte) in found.iter_mut().zip(block) {
        *found = u8::from(byte == b'{')
            | u8::from(byte == b'}')
            | u8::from(byte == b'(')
            | u8::from(byte == b')')
            | u8::from(byte == b'/')
            | u8::from(byte == b'"')
            | u8::from(byte == b'\'')
            | u8::from(byte == b'`');
    }
    let lanes = found.as_chunks::<LANE>().0;
    lanes.iter().rev().fold(0, |mask, lane| {
        mask << LANE
            | u64::from_le_bytes(*lane).wrapping_mul(TOP_BITS) >> (u64::BITS as usize - LANE)
    })
}

impl<'text> Stops<'text> {
    pub const fn new(text: &'text str) -> Self {
        Self {
            text: text.as_bytes(),
            base: text.len(),
            mask: 0,
        }
    }

    fn mask_at(&self, at: usize) -> u64 {
        let rest = &self.text[at..];
        rest.first_chunk().map_or_else(
            || {
                let mut block = [0; BLOCK];
                block[..rest.len()].copy_from_slice(rest);
                stops_in(&block)
            },
            stops_in,
        )
    }

    pub fn next(&mut self, from: usize) -> Option<usize> {
        let mut at = from;
        if at >= self.base && at - self.base < BLOCK {
            let left = self.mask >> (at - self.base);
            if left != 0 {
                return Some(at + left.trailing_zeros() as usize);
            }
            at = self.base + BLOCK;
        }
        while at < self.text.len() {
            let mask = self.mask_at(at);
            if mask != 0 {
                self.base = at;
                self.mask = mask;
                return Some(at + mask.trailing_zeros() as usize);
            }
            at += BLOCK;
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::Stops;

    const BYTES: &[u8] = b"{}()/\"'`ab |z\\#+*,-.0;<>[]_~";

    fn text_of(mut seed: u64, length: usize) -> String {
        std::iter::repeat_with(|| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            let at = (seed % 256) as usize;
            BYTES.get(at).map_or('x', |&byte| char::from(byte))
        })
        .take(length)
        .collect()
    }

    #[test]
    fn finds_the_stops_that_a_walk_over_every_byte_finds() {
        for length in 0..200 {
            let text = text_of(length as u64 + 1, length);
            let walked: Vec<usize> = text
                .char_indices()
                .filter(|(_, character)| "{}()/\"'`".contains(*character))
                .map(|(at, _)| at)
                .collect();
            let mut stops = Stops::new(&text);
            let mut found = Vec::new();
            let mut at = 0;
            while let Some(stop) = stops.next(at) {
                found.push(stop);
                at = stop + 1;
            }
            assert_eq!(found, walked, "{text}");
        }
    }
}
