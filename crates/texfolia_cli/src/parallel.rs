use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

/// Maps `items` on one thread per core, keeping their order. A single item
/// runs on this thread: starting threads costs more (about 0.5 ms) than
/// formatting or linting a small file.
pub fn map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    map_in_order(items, &(0..items.len()).collect::<Vec<_>>(), f)
}

/// `map`, starting with the items that take the longest, so that none of them
/// is still running after everything else is done.
pub fn map_largest_first<T: Sync, R: Send>(
    items: &[T],
    size: impl Fn(&T) -> usize,
    f: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let mut order: Vec<usize> = (0..items.len()).collect();
    order.sort_by_cached_key(|&index| std::cmp::Reverse(size(&items[index])));
    map_in_order(items, &order, f)
}

fn map_in_order<T: Sync, R: Send>(
    items: &[T],
    order: &[usize],
    f: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let threads = thread::available_parallelism()
        .map_or(1, |n| n.get())
        .min(items.len());
    if threads <= 1 {
        return items.iter().map(f).collect();
    }
    // Each thread takes the next item until none are left, so one large
    // file doesn't hold up the rest.
    let next = AtomicUsize::new(0);
    let work = || {
        let mut done = Vec::new();
        loop {
            let Some(&index) = order.get(next.fetch_add(1, Ordering::Relaxed)) else {
                return done;
            };
            done.push((index, f(&items[index])));
        }
    };
    let mut results: Vec<Option<R>> = items.iter().map(|_| None).collect();
    thread::scope(|scope| {
        let workers: Vec<_> = (1..threads).map(|_| scope.spawn(work)).collect();
        for (index, result) in work() {
            results[index] = Some(result);
        }
        for worker in workers {
            match worker.join() {
                Ok(done) => {
                    for (index, result) in done {
                        results[index] = Some(result);
                    }
                }
                Err(panic) => std::panic::resume_unwind(panic),
            }
        }
    });
    results
        .into_iter()
        .map(|result| result.expect("every item is mapped"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{map, map_largest_first};

    #[test]
    fn keeps_the_order() {
        let items: Vec<usize> = (0..1000).collect();
        assert_eq!(
            map(&items, |n| n * 2),
            (0..1000).map(|n| n * 2).collect::<Vec<_>>()
        );
        assert_eq!(
            map_largest_first(&items, |n| n % 7, |n| n * 2),
            (0..1000).map(|n| n * 2).collect::<Vec<_>>()
        );
        assert_eq!(map(&[7], |n| n + 1), vec![8]);
        assert!(map(&[] as &[u8], |n| *n).is_empty());
    }
}
