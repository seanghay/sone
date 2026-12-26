//! The thread that lays out and draws for one set of fonts.
//!
//! Fonts, their caches and laid out documents never leave it. JavaScript only
//! holds ids, and gets back sizes, JSON and finished pictures.
use std::{
    collections::HashMap,
    panic::{catch_unwind, AssertUnwindSafe},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, Sender},
        Arc, Condvar, Mutex, PoisonError, Weak,
    },
    thread::{self, JoinHandle},
};

use crate::{document::Document, error::Result, text::fonts::Fonts};

/// Nested nodes are laid out recursively, so allow as much as a main thread.
const STACK: usize = 8 << 20;

/// What the thread owns.
pub struct Studio {
    pub fonts: Fonts,
    documents: HashMap<u32, Document>,
    last: u32,
}

impl Studio {
    pub fn keep(&mut self, document: Document) -> u32 {
        self.last = self.last.wrapping_add(1);
        self.documents.insert(self.last, document);
        self.last
    }

    /// A document, and the fonts to draw it with.
    pub fn open(&mut self, id: u32) -> Result<(&mut Document, &mut Fonts)> {
        let document = self.documents.get_mut(&id);
        let document = document.ok_or("This object has been deleted.")?;
        Ok((document, &mut self.fonts))
    }

    pub fn discard(&mut self, id: u32) {
        self.documents.remove(&id);
    }
}

/// How many threads may work at once. All text goes through Skia's glyph cache,
/// which has one lock: two threads do about 1.5 times the work of one, but four
/// mostly wait for each other and do less than one.
const AT_ONCE: usize = 2;

static WORKING: Mutex<usize> = Mutex::new(0);
static FREED: Condvar = Condvar::new();

/// Permission to work, given back when dropped.
struct Turn;

impl Turn {
    fn wait() -> Self {
        let working = WORKING.lock().unwrap_or_else(PoisonError::into_inner);
        let full = |working: &mut usize| *working >= AT_ONCE;
        let working = FREED.wait_while(working, full);
        *working.unwrap_or_else(PoisonError::into_inner) += 1;
        Self
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        *WORKING.lock().unwrap_or_else(PoisonError::into_inner) -= 1;
        FREED.notify_one();
    }
}

type Job = Box<dyn FnOnce(&mut Studio) + Send>;

/// Sends work to the thread, which runs it in order and ends with the last
/// `Worker`.
#[derive(Clone)]
pub struct Worker(Arc<Sender<Job>>);

/// Ends a thread that may still have work.
pub struct Stop {
    closed: Arc<AtomicBool>,
    jobs: Weak<Sender<Job>>,
    thread: JoinHandle<()>,
}

impl Stop {
    pub fn is_finished(&self) -> bool {
        self.thread.is_finished()
    }

    /// Wait for the job in progress and drop the others. Skia must not be
    /// running while the process takes itself apart.
    pub fn stop(self) {
        self.closed.store(true, Ordering::Release);
        if let Some(jobs) = self.jobs.upgrade() {
            // Wake the thread if it is idle.
            let _ = jobs.send(Box::new(|_| ()));
        }
        let _ = self.thread.join();
    }
}

impl Worker {
    pub fn start() -> std::io::Result<(Self, Stop)> {
        let (sender, jobs) = channel::<Job>();
        let sender = Arc::new(sender);
        let closed = Arc::new(AtomicBool::new(false));
        let stopping = closed.clone();
        let thread = thread::Builder::new()
            .name("sone".into())
            .stack_size(STACK)
            .spawn(move || {
                let mut studio = Studio {
                    fonts: Fonts::new(),
                    documents: HashMap::new(),
                    last: 0,
                };
                for job in jobs {
                    let _turn = Turn::wait();
                    if stopping.load(Ordering::Acquire) {
                        break;
                    }
                    job(&mut studio);
                }
            })?;
        let stop = Stop {
            closed,
            jobs: Arc::downgrade(&sender),
            thread,
        };
        Ok((Self(sender), stop))
    }

    /// Run `job` and hand its outcome to `done`, both on the thread.
    pub fn run<T>(
        &self,
        job: impl FnOnce(&mut Studio) -> Result<T> + Send + 'static,
        done: impl FnOnce(Result<T>) + Send + 'static,
    ) {
        // Fails only once stopped, when nobody is left to answer.
        let _ = self.0.send(Box::new(move |studio| {
            let outcome = catch_unwind(AssertUnwindSafe(|| job(studio)));
            done(outcome.unwrap_or_else(|_| {
                studio.fonts.forget();
                Err("Sone's engine failed unexpectedly.".into())
            }));
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn survives_a_panic_and_keeps_the_order() {
        let (worker, stop) = Worker::start().unwrap();
        let (sender, results) = channel();
        for n in 0..3 {
            let sender = sender.clone();
            worker.run(
                move |_| if n == 1 { panic!("expected") } else { Ok(n) },
                move |outcome| sender.send(outcome.ok()).unwrap(),
            );
        }
        let seen: Vec<_> = results.iter().take(3).collect();
        assert_eq!(seen, [Some(0), None, Some(2)]);

        stop.stop();
        worker.run(|_| Ok(()), move |_| sender.send(Some(9)).unwrap());
        assert!(results.recv().is_err());
    }
}
