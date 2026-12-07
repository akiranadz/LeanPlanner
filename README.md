# LeanPlanner (`rev1.2`)

> **A zero-install, lightweight core planning engine inspired by Microsoft Project & Oracle Primavera P6.**

LeanPlanner delivers the high-value core functions of enterprise planning platforms—**WBS Timeline, Finish-to-Start (FS) Dependencies, Critical Path Method (CPM), Planned vs. Actual Dual-Bar Tracking, and 5-Day/7-Day Calendar Modes**—without the installation barriers, enterprise cost codes, or license servers.

### What's New in `rev1.2`
- **Undo / Redo History (`Ctrl+Z` / `Ctrl+Y`):** Bounded 50-step snapshot stack covering task edits, inserts, deletes, indents/outdents, subtree reorders, project renames, and calendar toggles, with toolbar `↶`/`↷` controls and inline **Undo** toast actions after deletions.
- **Subtree-Safe Reorder & Summary Delete:** Moving (`↑`/`↓`) a summary section moves its entire descendant subtree together within its sibling scope and remaps numeric predecessors cleanly; deleting a summary opens a choice dialog to either remove the subtree or promote child tasks up one level.
- **Auto Hierarchical WBS Codes (`1`, `1.1`, `1.1.1`):** Automatically computed across the WBS spreadsheet (`WBS` column), Gantt hover tooltips, CSV exports (`WBS_Code`), and Executive PDF reports.
- **Blob-Safe JSON & Excel CSV Downloads:** Replaced `data:` URI exports with `Blob` downloads so `#`, `%`, `&`, commas, and newlines in task names export safely, with a UTF-8 BOM prepended for Microsoft Excel.

<details>
<summary>Previous Release: What's New in rev1.1</summary>

- **Pinned WBS Authoring Toolbar & Inline Insert:** `+ Task`, `◆ Milestone`, and `+ Section` are permanently pinned at the top of the WBS pane (`Alt+N` / `Alt+M` / `Alt+S`), plus per-row `+` insert-below and `↑`/`↓` reorder actions with automatic numeric predecessor remapping.
- **Responsive Viewport & Pane Scaling:** Wrap-safe header toolbar, flex-driven workspace sizing (`100dvh`), live `window.resize` resync, `All Cols` / `Core Cols` toggle, and **Row Density** presets (`S` 36px / `M` 44px / `L` 54px).
- **Sticky Gantt Timeline Header & Cursor-Centered Zoom:** Date scale stays fixed while scrolling vertically, `Ctrl+Wheel` / `+` / `−` zoom stays anchored to the cursor, multi-year projects auto-fit on load with safe SVG width caps, and the legend sits in a non-overlapping bottom status bar.

</details>

---

## ⚡ Key Highlights for Admin-Controlled Corporate PCs

- **Zero Installation Required:** Requires 0 admin elevation. It is delivered as a portable local web application that runs 100% offline.
- **Double-Click Launch:** Simply double-click `launch.bat` or `index.html` to open directly in Microsoft Edge or Google Chrome.
- **100% Offline & Private:** No network requests, no telemetry, no cloud dependency. Project data stays strictly on your local PC.
- **Local-First File Support:** Save and load `.plan.json` project files directly, or export formatted `.csv` spreadsheets for Microsoft Excel reporting.

---

## 🛠️ Core Capabilities

| Feature | Description |
| :--- | :--- |
| **Master & Child WBS Hierarchy** | Multi-level outline nesting (Level 0 Master, Level 1 Sections, Level 2 Sub-summaries, Level 3 Tasks) with auto-generated WBS codes (`1`, `1.1`, `1.1.1`), date roll-up, duration calculation, and weighted progress roll-up. |
| **Interactive WBS Spreadsheet** | Fast keyboard/mouse data entry with fixed row alignment, 2-line task name support, direct Planned Finish editing, subtree-safe reorder/delete, and 50-step Undo/Redo (`Ctrl+Z` / `Ctrl+Y`). |
| **Finish-to-Start (FS) Scheduler** | Successors automatically adjust when predecessors move, with lag support (e.g., `1`, `2FS+3`). Detects and blocks circular dependencies. |
| **Dual-Bar Planned vs. Actual Gantt** | **Summary Bracket Bars:** MS Project / Primavera P6 style bracket bars with downward end hooks. <br>**Task Dual Bars:** Top bar (Planned baseline) + Bottom bar (Actual/Forecast progress with slip variance). |
| **Collapsible Outline Folding** | Click `▼` / `▶` to expand and collapse summary sections with 1:1 synchronized row heights across WBS and Gantt. |
| **Critical Path Method (CPM)** | Automatically computes Early/Late dates, Total Float, and highlights zero-float critical paths with one click. |
| **5-Day vs. 7-Day Calendar Modes** | Default 5-day work week automatically skips Saturdays and Sundays. Toggle anytime to 7-day continuous mode. |
| **Dynamic Timeline Zooming** | Smooth zoom in/out via `+` / `−` toolbar buttons, `Year`/`Month`/`Week`/`Day` presets, 1-click **Fit to Screen**, and fluid `Ctrl + Mouse Wheel` zooming centered on your cursor. |
| **Executive Contract PDF Export** | 1-Click instant PDF download matching real-world Oracle Primavera P6 and MS Project contract layouts (side-by-side WBS table & Gantt timeline on every page, 2-tier Quarters/Months header, Summary brackets `[====]`, Milestones `◆ Date`, Data Date red line, and P6 title block footer). |
| **Excel Export & Demo Project** | Preloaded with the 37-task Commercial Building & Facility Construction schedule, showcasing Master WBS roll-ups, MEP sub-summaries, slip variance, and critical paths, plus CSV export for Microsoft Excel reporting. |

---

## 🚀 Quick Start & Deployment

1. **Launch Directly (Offline):**
   - Double-click `launch.bat`, or
   - Double-click `index.html` in Windows Explorer.
2. **Local Preview Server:**
   ```bash
   node preview.js
   ```
   Open `http://localhost:3000` in any web browser.
3. **Run Automated Unit Tests:**
   ```bash
   node tests/unit/test_scheduler.js
   node tests/unit/test_hierarchy.js
   node tests/unit/test_zoom.js
   node tests/unit/test_pdf_export.js
   node tests/unit/test_rev12.js
   ```
4. **Cloud / Static Web Deployment:**
   - **Vercel:** Run `vercel` or connect git repository (configured via `vercel.json` with security headers and caching).
   - **GitHub Pages:** Automated via `.github/workflows/deploy.yml` on push to `main`.
   - **Static Hosting / S3 / Cloudflare Pages:** Deploy directory root directly as a static web app.

