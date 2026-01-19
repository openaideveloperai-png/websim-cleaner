/*
  main.js
  - Recursively traverses document and all shadow roots to find and remove
    element with id "websim-logo-container".
  - Uses MutationObserver to react to new nodes.
  - Exposes simple UI controls in index.html.
*/

const TARGET_ID = 'websim-logo-container';
const logEl = document.getElementById('log');
const statusEl = document.getElementById('status');
const forceBtn = document.getElementById('forceScan');
const stopBtn = document.getElementById('stopBtn');

function log(...args) {
  const line = args.map(a => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
  const time = new Date().toLocaleTimeString();
  logEl.textContent = `${time} — ${line}\n` + logEl.textContent;
}

// Recursively traverse a node and its shadow roots searching for target by id.
// Returns array of removed elements (could be empty).
function findAndRemoveInNode(root) {
  const removed = [];
  // If root is element-like, check it directly
  try {
    if (root.nodeType === Node.ELEMENT_NODE) {
      const el = /** @type {Element} */ (root);
      if (el.id === TARGET_ID) {
        el.remove();
        removed.push(el);
      }
    }
  } catch (e) {
    // ignore cross-origin or other access issues
  }

  // Query within light DOM of root (if it's a Document or Element)
  try {
    if (root.querySelectorAll) {
      const q = root.querySelectorAll(`#${CSS.escape(TARGET_ID)}`);
      q.forEach(el => {
        el.remove();
        removed.push(el);
      });
    }
  } catch (e) {
    // ignore
  }

  // Now traverse children and shadow roots
  const walker = (node) => {
    node.childNodes && node.childNodes.forEach(child => {
      try {
        if (child.nodeType === Node.ELEMENT_NODE) {
          const ce = /** @type {Element} */ (child);
          if (ce.id === TARGET_ID) {
            ce.remove();
            removed.push(ce);
          }
          // If element has shadowRoot (open) traverse it
          if (ce.shadowRoot) {
            const subRemoved = findAndRemoveInNode(ce.shadowRoot);
            removed.push(...subRemoved);
          }
        }
        // Recurse into child
        walker(child);
      } catch (err) {
        // ignore
      }
    });
  };
  walker(root);
  return removed;
}

// Full scan across document and all accessible shadow roots
function fullScan() {
  let totalRemoved = [];
  try {
    totalRemoved = findAndRemoveInNode(document);
    // Also check document.documentElement in case some structure hides nodes
    if (document.documentElement) {
      const more = findAndRemoveInNode(document.documentElement);
      totalRemoved.push(...more);
    }
  } catch (e) {
    // ignore
  }
  if (totalRemoved.length > 0) {
    log(`Removed ${totalRemoved.length} element(s).`);
    statusEl.textContent = `Removed ${totalRemoved.length} element(s). Still watching for new ones...`;
  } else {
    log('No matching element found this scan.');
  }
  return totalRemoved.length;
}

let observer = null;
let scanning = true;

// Observe additions to DOM and to shadow roots (best-effort)
function startObserver() {
  if (observer) return;
  observer = new MutationObserver(mutations => {
    let triggered = false;
    for (const m of mutations) {
      // if nodes were added, attempt a targeted removal
      if (m.addedNodes && m.addedNodes.length) {
        triggered = true;
        m.addedNodes.forEach(node => {
          try {
            const removed = findAndRemoveInNode(node);
            if (removed.length) {
              log(`Removed ${removed.length} new element(s) from mutation.`);
            }
          } catch (e) {}
        });
      }
      // attribute changes might reveal id assignment
      if (m.type === 'attributes' && m.target) {
        try {
          if (m.target.id === TARGET_ID) {
            m.target.remove();
            log('Removed element that was just assigned the target id.');
          }
        } catch (e) {}
      }
    }
    if (triggered === false) {
      // fallback: do a light full scan occasionally
      // but don't spam
      setTimeout(() => { fullScan(); }, 250);
    }
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['id'] });

  // Monkey-patch attachShadow to detect newly created shadow roots (best-effort)
  try {
    if (!Element.prototype.__patchedAttachShadow) {
      const original = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function(init) {
        const sr = original.call(this, init);
        // scan the new shadow root after a short delay
        setTimeout(() => {
          try {
            const removed = findAndRemoveInNode(sr);
            if (removed.length) log(`Removed ${removed.length} element(s) from new shadow root.`);
          } catch (e) {}
        }, 20);
        return sr;
      };
      Element.prototype.__patchedAttachShadow = true;
    }
  } catch (e) {
    // ignore in restricted environments
  }
}

function stopObserver() {
  if (observer) {
    observer.disconnect();
    observer = null;
  }
}

// Periodic full scans (keeps trying even if not detected)
const SCAN_INTERVAL = 2500;
let scanIntervalId = null;
function startPeriodicScan() {
  if (scanIntervalId) return;
  scanIntervalId = setInterval(() => {
    if (!scanning) return;
    fullScan();
  }, SCAN_INTERVAL);
}

function stopPeriodicScan() {
  if (scanIntervalId) {
    clearInterval(scanIntervalId);
    scanIntervalId = null;
  }
}

// Wiring UI
forceBtn.addEventListener('click', () => {
  const n = fullScan();
  statusEl.textContent = `Manual scan completed — removed ${n} element(s).`;
});

stopBtn.addEventListener('click', () => {
  scanning = !scanning;
  if (!scanning) {
    stopObserver();
    stopPeriodicScan();
    stopBtn.textContent = 'Resume auto-scan';
    statusEl.textContent = 'Auto-scan paused.';
    log('Auto-scan paused by user.');
  } else {
    startObserver();
    startPeriodicScan();
    stopBtn.textContent = 'Stop auto-scan';
    statusEl.textContent = `Attempting to remove element with id "${TARGET_ID}" (including in shadow roots)...`;
    log('Auto-scan resumed by user.');
  }
});

// Start immediately
log(`Starting watcher for id="${TARGET_ID}"`);
startObserver();
startPeriodicScan();

// Also run an initial scan immediately (and a small follow-up to catch microtiming)
fullScan();
setTimeout(fullScan, 120);