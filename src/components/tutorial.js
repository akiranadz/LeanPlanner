/**
 * LeanPlanner - Lightweight Interactive Spotlight Tutorial
 * Zero-dependency guided walkthrough covering task authoring, WBS section levels,
 * drag-and-drop reordering, column filtering, Gantt/CPM, Undo/Redo, and exports.
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TutorialManager = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORAGE_KEY = 'leanplanner_tour_seen_v1';

  const TOUR_STEPS = [
    {
      id: 'add-tasks',
      selector: '.wbs-toolbar-left',
      title: 'Add Tasks, Milestones & Sections',
      body: 'Use <strong>+ Task</strong>, <strong>◆ Milestone</strong>, or <strong>+ Section</strong> to build your schedule. Select any row first to insert directly underneath it, or click the inline <strong>+</strong> button on any row.',
      tips: [
        '<kbd>Alt+N</kbd> New Task',
        '<kbd>Alt+M</kbd> Milestone',
        '<kbd>Alt+S</kbd> Section'
      ]
    },
    {
      id: 'section-levels',
      selector: '.wbs-table-wrapper',
      maxHighlightHeight: 205,
      title: 'Section Levels & WBS Colors',
      body: 'Use <strong>← Outdent</strong> and <strong>→ Indent</strong> in the Actions column to nest tasks under summary sections. Summary rows auto-roll up dates, duration, and % Done—and color-code by outline level:',
      levels: [
        { cls: 'tour-lvl-0', label: 'Level 0 (Black)', desc: 'Master Project root' },
        { cls: 'tour-lvl-1', label: 'Level 1 (Blue)', desc: 'Major phases / sections' },
        { cls: 'tour-lvl-2', label: 'Level 2 (Orange)', desc: 'Sub-sections' },
        { cls: 'tour-lvl-3', label: 'Level 3+ (Gray)', desc: 'Deeper sub-summaries' }
      ],
      tips: ['Click <strong>▼ / ▶</strong> on any section to fold or expand its child rows.']
    },
    {
      id: 'drag-and-deps',
      selector: '.wbs-table-wrapper',
      maxHighlightHeight: 205,
      title: 'Drag Reordering & FS Predecessors',
      body: 'Grab the <strong>2×3 dotted handle</strong> on the left edge of any row to drag it anywhere in the schedule—dragging a summary moves all of its nested children together.',
      tips: [
        'Link tasks in the <strong>Pred</strong> column using row numbers (e.g. <code>3</code> or <code>4FS+2</code>).',
        'Predecessor row numbers automatically remap when you drag, insert, or delete rows.'
      ]
    },
    {
      id: 'columns-density',
      selector: '.wbs-toolbar-right',
      title: 'Column Filter & Row Density',
      body: 'Open <strong>Columns ▾</strong> to show or hide individual fields (Actuals, Slip, Float, Actions) or apply 1-click presets (<strong>All</strong>, <strong>Core</strong>, <strong>Tracking</strong>, <strong>Minimal</strong>).',
      tips: [
        'Switch row height with <strong>S / M / L</strong> to view more rows at once.',
        'Drag the center divider bar to resize WBS vs. Gantt panes (double-click to reset).'
      ]
    },
    {
      id: 'gantt-cpm',
      selector: '.gantt-toolbar',
      title: 'Dual-Bar Gantt, Zoom & Critical Path',
      body: 'Each task renders a <strong>Planned Baseline</strong> bar (top) and <strong>Actual / Forecast</strong> bar (bottom) so schedule slip is immediately visible. Hover any bar for full metrics or click it to jump to its WBS row.',
      tips: [
        'Use <strong>Year / Month / Week / Day / Fit</strong> or <kbd>Ctrl+Wheel</kbd> to zoom around your cursor.',
        'Toggle <strong>Critical Path</strong> in the top bar to highlight zero-float tasks, or switch <strong>5-Day / 7-Day</strong> calendars.'
      ]
    },
    {
      id: 'undo-export',
      selector: '.toolbar-actions',
      title: '50-Step Undo/Redo & Offline Export',
      body: 'Every edit is auto-saved locally in your browser with up to <strong>50 steps of Undo &amp; Redo</strong> via the top navbar icons or keyboard shortcuts.',
      tips: [
        '<kbd>Ctrl+Z</kbd> Undo &nbsp;•&nbsp; <kbd>Ctrl+Y</kbd> Redo',
        'Use <strong>Save</strong> for portable <code>.plan.json</code> backups, or open <strong>Export ▾</strong> for Executive P6/MSP <strong>PDF</strong> and Excel <strong>CSV</strong>.'
      ]
    }
  ];

  function computeCardPosition(targetRect, cardWidth, cardHeight, viewportW, viewportH) {
    const pad = 12;
    const gap = 12;
    const w = Math.min(cardWidth || 350, Math.max(240, viewportW - pad * 2));
    const h = cardHeight || 240;

    if (!targetRect) {
      return {
        left: Math.max(pad, Math.round((viewportW - w) / 2)),
        top: Math.max(pad, Math.round((viewportH - h) / 2))
      };
    }

    let left = targetRect.left + (targetRect.width - w) / 2;
    left = Math.max(pad, Math.min(left, viewportW - w - pad));

    let top;
    if (targetRect.bottom + gap + h <= viewportH - pad) {
      top = targetRect.bottom + gap;
    } else if (targetRect.top - gap - h >= pad) {
      top = targetRect.top - gap - h;
    } else {
      top = Math.max(pad, Math.min(viewportH - h - pad, Math.round((viewportH - h) / 2)));
    }

    return {
      left: Math.round(left),
      top: Math.round(top)
    };
  }

  class TutorialManager {
    constructor(options = {}) {
      this.steps = Array.isArray(options.steps) && options.steps.length ? options.steps : TOUR_STEPS;
      this.storageKey = options.storageKey || STORAGE_KEY;
      this.onClose = options.onClose || null;

      this.currentIndex = 0;
      this.isOpen = false;
      this.rootEl = null;
      this.spotlightEl = null;
      this.cardEl = null;

      this._onKeyDown = this._handleKeyDown.bind(this);
      this._onResize = this._handleResize.bind(this);
    }

    hasSeen() {
      try {
        if (typeof localStorage !== 'undefined') {
          return localStorage.getItem(this.storageKey) === '1';
        }
      } catch (e) {
        // ignore storage access errors
      }
      return false;
    }

    shouldAutoStart() {
      return !this.hasSeen();
    }

    markSeen() {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(this.storageKey, '1');
        }
      } catch (e) {
        // ignore storage access errors
      }
    }

    start(stepIndex = 0) {
      this.currentIndex = Math.max(0, Math.min(this.steps.length - 1, stepIndex));
      this.isOpen = true;
      if (typeof document === 'undefined') return;

      this.ensureDOM();
      this.rootEl.hidden = false;
      document.addEventListener('keydown', this._onKeyDown, true);
      if (typeof window !== 'undefined') {
        window.addEventListener('resize', this._onResize);
      }

      this.renderStep();
      const primaryBtn = this.cardEl.querySelector('.tour-btn-next');
      if (primaryBtn) primaryBtn.focus({ preventScroll: true });
    }

    close(markComplete = true) {
      if (!this.isOpen) return;
      this.isOpen = false;
      if (markComplete) this.markSeen();

      if (this.rootEl) {
        this.rootEl.hidden = true;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('keydown', this._onKeyDown, true);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', this._onResize);
      }
      if (this.onClose) this.onClose();
    }

    next() {
      if (this.currentIndex >= this.steps.length - 1) {
        this.close(true);
        return false;
      }
      this.currentIndex++;
      if (this.isOpen && typeof document !== 'undefined') this.renderStep();
      return true;
    }

    prev() {
      if (this.currentIndex <= 0) return false;
      this.currentIndex--;
      if (this.isOpen && typeof document !== 'undefined') this.renderStep();
      return true;
    }

    goTo(index) {
      const clamped = Math.max(0, Math.min(this.steps.length - 1, index));
      this.currentIndex = clamped;
      if (this.isOpen && typeof document !== 'undefined') this.renderStep();
    }

    getCurrentStep() {
      return this.steps[this.currentIndex] || null;
    }

    ensureDOM() {
      if (this.rootEl || typeof document === 'undefined') return;

      const root = document.createElement('div');
      root.className = 'tour-overlay';
      root.id = 'leanplanner-tour';
      root.hidden = true;
      root.innerHTML = `
        <div class="tour-backdrop" aria-hidden="true"></div>
        <div class="tour-spotlight" aria-hidden="true"></div>
        <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-step-title">
          <div class="tour-card-header">
            <span class="tour-step-counter"></span>
            <button type="button" class="tour-btn-close" title="Close tutorial (Esc)" aria-label="Close tutorial">×</button>
          </div>
          <h3 id="tour-step-title" class="tour-step-title"></h3>
          <p class="tour-step-body"></p>
          <div class="tour-levels" hidden></div>
          <ul class="tour-tips" hidden></ul>
          <div class="tour-card-footer">
            <div class="tour-dots" role="tablist" aria-label="Tutorial steps"></div>
            <div class="tour-actions">
              <button type="button" class="btn tour-btn-skip">Skip</button>
              <button type="button" class="btn tour-btn-prev">Back</button>
              <button type="button" class="btn btn-accent tour-btn-next">Next</button>
            </div>
          </div>
        </div>
      `;

      document.body.appendChild(root);
      this.rootEl = root;
      this.spotlightEl = root.querySelector('.tour-spotlight');
      this.cardEl = root.querySelector('.tour-card');

      root.querySelector('.tour-btn-close').addEventListener('click', () => this.close(true));
      root.querySelector('.tour-btn-skip').addEventListener('click', () => this.close(true));
      root.querySelector('.tour-btn-prev').addEventListener('click', () => this.prev());
      root.querySelector('.tour-btn-next').addEventListener('click', () => this.next());
      root.querySelector('.tour-dots').addEventListener('click', (e) => {
        const dot = e.target.closest('.tour-dot');
        if (dot) this.goTo(parseInt(dot.dataset.stepIndex, 10));
      });
    }

    renderStep() {
      if (!this.cardEl) return;
      const step = this.getCurrentStep();
      if (!step) return;

      const total = this.steps.length;
      const isFirst = this.currentIndex === 0;
      const isLast = this.currentIndex === total - 1;

      this.cardEl.querySelector('.tour-step-counter').textContent = `Quick Tour • Step ${this.currentIndex + 1} of ${total}`;
      this.cardEl.querySelector('.tour-step-title').textContent = step.title;
      this.cardEl.querySelector('.tour-step-body').innerHTML = step.body;

      const levelsEl = this.cardEl.querySelector('.tour-levels');
      if (Array.isArray(step.levels) && step.levels.length) {
        levelsEl.hidden = false;
        levelsEl.innerHTML = step.levels.map(lvl => `
          <div class="tour-level-row">
            <span class="tour-level-chip ${lvl.cls}">${lvl.label}</span>
            <span class="tour-level-desc">${lvl.desc}</span>
          </div>
        `).join('');
      } else {
        levelsEl.hidden = true;
        levelsEl.innerHTML = '';
      }

      const tipsEl = this.cardEl.querySelector('.tour-tips');
      if (Array.isArray(step.tips) && step.tips.length) {
        tipsEl.hidden = false;
        tipsEl.innerHTML = step.tips.map(tip => `<li>${tip}</li>`).join('');
      } else {
        tipsEl.hidden = true;
        tipsEl.innerHTML = '';
      }

      const dotsEl = this.cardEl.querySelector('.tour-dots');
      dotsEl.innerHTML = this.steps.map((s, idx) => `
        <button type="button" class="tour-dot ${idx === this.currentIndex ? 'is-active' : ''}" data-step-index="${idx}" aria-label="Step ${idx + 1}: ${s.title}" aria-selected="${idx === this.currentIndex}"></button>
      `).join('');

      const btnPrev = this.cardEl.querySelector('.tour-btn-prev');
      const btnNext = this.cardEl.querySelector('.tour-btn-next');
      const btnSkip = this.cardEl.querySelector('.tour-btn-skip');
      btnPrev.hidden = isFirst;
      btnSkip.hidden = isLast;
      btnNext.textContent = isLast ? 'Get Started' : 'Next →';

      this.positionOverlay(step);
    }

    positionOverlay(step) {
      if (!this.spotlightEl || !this.cardEl || typeof window === 'undefined') return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const targetEl = step && step.selector ? document.querySelector(step.selector) : null;
      let targetRect = null;

      if (targetEl) {
        const raw = targetEl.getBoundingClientRect();
        if (raw.width > 0 && raw.height > 0) {
          const pad = 4;
          const clampedH = step.maxHighlightHeight ? Math.min(raw.height, step.maxHighlightHeight) : raw.height;
          const top = Math.max(4, raw.top - pad);
          const left = Math.max(4, raw.left - pad);
          const width = Math.min(vw - left - 4, raw.width + pad * 2);
          const height = Math.min(vh - top - 4, clampedH + pad * 2);

          targetRect = { top, left, width, height, right: left + width, bottom: top + height };
          this.spotlightEl.hidden = false;
          this.spotlightEl.style.top = `${Math.round(top)}px`;
          this.spotlightEl.style.left = `${Math.round(left)}px`;
          this.spotlightEl.style.width = `${Math.round(width)}px`;
          this.spotlightEl.style.height = `${Math.round(height)}px`;
        }
      }

      if (!targetRect) {
        this.spotlightEl.hidden = true;
      }

      const cardRect = this.cardEl.getBoundingClientRect();
      const pos = computeCardPosition(targetRect, cardRect.width || 350, cardRect.height || 240, vw, vh);
      this.cardEl.style.left = `${pos.left}px`;
      this.cardEl.style.top = `${pos.top}px`;
    }

    _handleKeyDown(e) {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close(true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        this.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        this.prev();
      }
    }

    _handleResize() {
      if (!this.isOpen) return;
      this.positionOverlay(this.getCurrentStep());
    }
  }

  TutorialManager.TOUR_STEPS = TOUR_STEPS;
  TutorialManager.STORAGE_KEY = STORAGE_KEY;
  TutorialManager.computeCardPosition = computeCardPosition;

  return TutorialManager;
});
