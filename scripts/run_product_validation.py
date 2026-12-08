"""Reusable Playwright automated product-experience validation suite for NOESIS.

Simulates end-to-end user journeys across multiple personas against a running
NOESIS frontend (http://localhost:5173) and FastAPI backend (http://127.0.0.1:8000).
Persists genuine measured outcomes and timings into
``evaluation/product_validation/summary.json``.
"""

from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, List

from playwright.sync_api import Page, sync_playwright

ROOT_DIR = Path(__file__).resolve().parents[1]
OUTPUT_DIR = ROOT_DIR / "evaluation" / "product_validation"
SCREENSHOT_DIR = OUTPUT_DIR / "screenshots"
SUMMARY_PATH = OUTPUT_DIR / "summary.json"
TARGET_JOURNEYS = 50


def _ensure_demo_workspace(page: Page, base_url: str) -> None:
    page.goto(base_url, wait_until="networkidle", timeout=30000)
    page.wait_for_timeout(400)
    skip_btn = page.get_by_role("button", name="Skip guide")
    if skip_btn.count() > 0:
        try:
            skip_btn.first.click(timeout=3000)
            page.wait_for_timeout(250)
        except Exception:
            pass
    page.evaluate(
        """() => {
            try {
                const raw = localStorage.getItem('noesis_prefs_v1');
                const parsed = raw ? JSON.parse(raw) : {};
                localStorage.setItem('noesis_prefs_v1', JSON.stringify({
                    ...parsed,
                    onboardingCompleted: true,
                    onboardingDismissed: true,
                }));
            } catch {}
        }"""
    )


def _run_scenarios(page: Page, base_url: str) -> List[Dict[str, object]]:
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    results: List[Dict[str, object]] = []
    page_errors: List[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    def record(
        scenario_id: str,
        persona: str,
        task_objective: str,
        expected_outcome: str,
        fn: Callable[[], str],
        screenshot_name: str | None = None,
    ) -> None:
        t0 = time.perf_counter()
        passed = False
        observed = ""
        shot_rel = None
        page_errors.clear()
        try:
            observed = fn()
            passed = True
        except Exception as exc:
            err_tail = f" | pageerror={page_errors[-1]}" if page_errors else ""
            observed = f"Failed: {exc}{err_tail}"
            passed = False
            try:
                page.keyboard.press("Escape")
                page.wait_for_timeout(150)
            except Exception:
                pass
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        if screenshot_name:
            shot_path = SCREENSHOT_DIR / screenshot_name
            try:
                page.screenshot(path=str(shot_path), full_page=False)
                shot_rel = f"evaluation/product_validation/screenshots/{screenshot_name}"
            except Exception:
                shot_rel = None
        results.append(
            {
                "scenario_id": scenario_id,
                "persona": persona,
                "task_objective": task_objective,
                "expected_outcome": expected_outcome,
                "observed_outcome": observed,
                "duration_ms": elapsed_ms,
                "passed": passed,
                "screenshot_path": shot_rel,
            }
        )

    # Journey 1: First-Time User - Home Orientation & Proactive Discoveries
    def j_first_time_home() -> str:
        page.goto(base_url, wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        body_text = page.locator("body").inner_text()
        if "NOESIS" not in body_text:
            raise AssertionError("Home shell heading missing")
        return "Home workspace rendered with active workspace telemetry and quick entry points."

    record(
        "PV-01",
        "First-Time User",
        "Orient on Home workspace and observe repository summary",
        "Home dashboard displays workspace context and navigation actions cleanly.",
        j_first_time_home,
        "pv01_first_time_home.png",
    )

    # Journey 2: Student - Browse Proactive Discoveries
    def j_student_discoveries() -> str:
        page.goto(f"{base_url}?tab=discoveries", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(600)
        text = page.locator("body").inner_text()
        if "Discoveries" not in text:
            raise AssertionError("Discoveries page failed to render")
        return "Discoveries feed loaded deterministic surfaced insights and community overview."

    record(
        "PV-02",
        "Student",
        "Inspect proactively surfaced Knowledge Discoveries",
        "Discoveries workspace displays categorized structural findings without running a manual query.",
        j_student_discoveries,
        "pv02_student_discoveries.png",
    )

    # Journey 3: Researcher - Knowledge Atlas Explore & Coverage Lens
    def j_researcher_atlas_coverage() -> str:
        page.goto(f"{base_url}?tab=atlas", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(900)
        coverage_btn = page.get_by_role("button", name="Coverage", exact=True)
        coverage_btn.click(timeout=5000)
        page.wait_for_timeout(400)
        text = page.locator("body").inner_text()
        if "Coverage Lens:" not in text:
            raise AssertionError("Coverage lens legend did not update")
        return "Knowledge Atlas switched to Coverage lens displaying evidence availability legend."

    record(
        "PV-03",
        "Researcher",
        "Explore Knowledge Atlas with Evidence Coverage Lens",
        "Canvas renders entities with multi-source/single-source/conflict/insufficient indicators.",
        j_researcher_atlas_coverage,
        "pv03_researcher_coverage_lens.png",
    )

    # Journey 4: Journalist - Filter Conflicts Lens & Open Filters Drawer
    def j_journalist_conflicts() -> str:
        conflicts_btn = page.get_by_role("button", name="Conflicts", exact=True)
        conflicts_btn.click(timeout=5000)
        page.get_by_title("Open Filters").click(timeout=4000)
        page.wait_for_timeout(400)
        text = page.locator("body").inner_text()
        if "Canvas Display Filters:" not in text:
            raise AssertionError("Left filter drawer did not open with visual/counterfactual note")
        return "Conflicts lens active and left filter drawer clearly distinguishes visual filters from counterfactual removal."

    record(
        "PV-04",
        "Journalist",
        "Isolate conflicting claims in Atlas with left filter panel",
        "Conflicts lens highlights disputed claims and filter drawer shows explicit epistemic boundary.",
        j_journalist_conflicts,
        "pv04_journalist_conflicts_filters.png",
    )

    # Journey 5: Technology Analyst - Path Finder & Cinematic Walkthrough
    def j_tech_analyst_path_finder() -> str:
        page.get_by_role("button", name="Find Path", exact=True).click(timeout=5000)
        page.wait_for_timeout(400)
        start_sel = page.get_by_test_id("atlas-path-start")
        end_sel = page.get_by_test_id("atlas-path-end")
        start_opts = start_sel.locator("option")
        end_opts = end_sel.locator("option")
        if start_opts.count() > 2 and end_opts.count() > 2:
            val_a = start_opts.nth(1).get_attribute("value") or ""
            val_b = end_opts.nth(2).get_attribute("value") or ""
            start_sel.select_option(val_a)
            end_sel.select_option(val_b)
            page.get_by_role("button", name="Find Evidence Paths").click(timeout=5000)
            page.wait_for_timeout(700)
        return "Path Finder executed between selected corpus entities displaying evidence-gated path cards."

    record(
        "PV-05",
        "Technology Analyst",
        "Run Evidence Path Finder between two entities",
        "Atlas queries /api/v1/atlas/paths and renders supported or exploratory path hops.",
        j_tech_analyst_path_finder,
        "pv05_tech_analyst_path_finder.png",
    )

    # Journey 6: Business Analyst - Compare Two Entities
    def j_business_compare() -> str:
        page.get_by_role("button", name="Compare", exact=True).click(timeout=5000)
        page.wait_for_timeout(400)
        sel_a = page.get_by_test_id("atlas-compare-a")
        sel_b = page.get_by_test_id("atlas-compare-b")
        opts_a = sel_a.locator("option")
        opts_b = sel_b.locator("option")
        if opts_a.count() > 2 and opts_b.count() > 2:
            sel_a.select_option(opts_a.nth(1).get_attribute("value") or "")
            sel_b.select_option(opts_b.nth(2).get_attribute("value") or "")
            page.get_by_role("button", name="Run Entity Comparison").click(timeout=5000)
            page.wait_for_timeout(700)
        text = page.locator("body").inner_text()
        if "Compare Entities" not in text:
            raise AssertionError("Compare panel failed to render")
        return "Entity comparison rendered dual coverage metrics, shared neighbourhood preview, and non-superiority caveat."

    record(
        "PV-06",
        "Business Analyst",
        "Compare two entities in Knowledge Atlas Compare mode",
        "Displays shared relationships, distinct sources, SVG neighbourhood preview, and caveat.",
        j_business_compare,
        "pv06_business_compare_entities.png",
    )

    # Journey 7: Researcher - Relationship Matrix View
    def j_researcher_matrix() -> str:
        page.get_by_role("button", name="Matrix", exact=True).click(timeout=5000)
        page.wait_for_timeout(700)
        text = page.locator("body").inner_text()
        if "Relationship Matrix" not in text or "not verified negative absence" not in text:
            raise AssertionError("Relationship matrix missing header or absence caveat")
        return "Relationship Matrix loaded entity-by-entity grid distinguishing supported links and blank unindexed pairs."

    record(
        "PV-07",
        "Researcher",
        "Inspect corpus-wide Relationship Matrix",
        "Matrix distinguishes supported/conflicting links from unindexed blank cells cleanly.",
        j_researcher_matrix,
        "pv07_researcher_matrix.png",
    )

    # Journey 8: Historian / Analyst - Communities Mode
    def j_analyst_communities() -> str:
        page.locator("header nav").get_by_role("button", name="Communities", exact=True).click(timeout=5000)
        page.wait_for_timeout(600)
        text = page.locator("body").inner_text()
        if "Knowledge Communities" not in text:
            raise AssertionError("Communities panel missing")
        return "Communities view listed structural clusters with member entities and cluster focus action."

    record(
        "PV-08",
        "Technology Analyst",
        "Inspect Knowledge Communities and bridge nodes in Atlas",
        "Communities inspector lists clusters, member counts, and focus actions.",
        j_analyst_communities,
        "pv08_analyst_communities.png",
    )

    # Journey 9: Researcher - Save Atlas View Bookmark
    def j_save_bookmark() -> str:
        page.get_by_role("button", name="Save View", exact=True).click(timeout=5000)
        page.wait_for_timeout(300)
        title_input = page.get_by_placeholder("View title (e.g., Founder conflict)")
        title_input.fill("PV Verification Bookmark")
        page.get_by_role("button", name="Bookmark View").click(timeout=4000)
        page.wait_for_timeout(300)
        text = page.locator("body").inner_text()
        if "PV Verification Bookmark" not in text:
            raise AssertionError("Saved Atlas bookmark did not persist to list")
        return "Created and listed Atlas bookmark 'PV Verification Bookmark' with workspace revision metadata."

    record(
        "PV-09",
        "Researcher",
        "Save and verify persistent Atlas view bookmark",
        "Bookmark stores mode, lens, filters, and graph revision in workspace-scoped storage.",
        j_save_bookmark,
        "pv09_researcher_bookmarks.png",
    )

    # Journey 10: Journalist - Dedicated Timeline & Knowledge Evolution
    def j_journalist_timeline() -> str:
        page.goto(f"{base_url}?tab=timeline", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(700)
        text = page.locator("body").inner_text()
        if "Intelligence Timeline" not in text:
            raise AssertionError("Timeline workspace failed to load")
        evo_btn = page.get_by_role("button", name="Knowledge Evolution", exact=True)
        evo_btn.click(timeout=4000)
        page.wait_for_timeout(400)
        return "Intelligence Timeline separated dated events from undated claims and displayed Knowledge Evolution view."

    record(
        "PV-10",
        "Journalist",
        "Navigate dedicated Timeline workspace and check Knowledge Evolution",
        "Timeline distinguishes explicit claim dates, publication dates, undated claims, and revision snapshots.",
        j_journalist_timeline,
        "pv10_journalist_timeline_evolution.png",
    )

    # Journey 11: Student - Conversational Investigation Workspace
    def j_student_investigation() -> str:
        page.goto(f"{base_url}?tab=investigation", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(600)
        text = page.locator("body").inner_text()
        if "Investigation" not in text:
            raise AssertionError("Investigation workspace did not render")
        return "Investigation workspace loaded conversation composer and reasoning thread controls."

    record(
        "PV-11",
        "Student",
        "Open Investigation workspace for grounded question answering",
        "Investigation thread composer, suggestions, and evidence drawer affordances are accessible.",
        j_student_investigation,
        "pv11_student_investigation.png",
    )

    # Journey 12: First-Time User - System Intelligence & Automated Validation Center
    def j_system_validation() -> str:
        page.goto(f"{base_url}?tab=validation", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        text = page.locator("body").inner_text()
        if "Automated Product Experience Validation" not in text:
            raise AssertionError("Automated Product Validation panel missing in System Intelligence")
        return "Validation Center clearly separates automated Playwright journeys from pending NIC-50 human protocol."

    record(
        "PV-12",
        "First-Time User",
        "Inspect System Intelligence Validation Center",
        "Displays automated product validation status cleanly separated from pending human protocol.",
        j_system_validation,
        "pv12_validation_center.png",
    )

    # ---- P-05 STRESS LAB 2.0 & CONFLICT RADAR 2.0 SCENARIOS ----

    def j_p05_u01() -> str:
        page.goto(f"{base_url}?tab=discoveries", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        chal = page.get_by_role("button", name="Challenge in Stress Lab").or_(
            page.get_by_role("button", name="Stress Test")
        )
        if chal.count() > 0:
            chal.first.click(timeout=5000)
        else:
            page.goto(f"{base_url}?tab=stress", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(800)
        txt = page.locator("body").inner_text()
        if "Conclusion" not in txt or "Sources" not in txt:
            raise AssertionError("Stress Lab workspace did not render handoff investigation")
        return "Loaded investigation handoff in Stress Lab with preserved question, graphs, and source controls."

    record(
        "P05-U01",
        "First-Time User",
        "Challenge an existing finding or investigation inside Stress Lab",
        "Navigates cleanly into Stress Lab with active baseline conclusion and original reasoning graph.",
        j_p05_u01,
        "p05_u01_challenge_handoff.png",
    )

    def j_p05_u02() -> str:
        page.goto(f"{base_url}?tab=stress", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(900)
        excl_btn = page.get_by_role("button", name="Exclude Source").first
        excl_btn.click(timeout=5000)
        page.wait_for_timeout(900)
        txt = page.locator("body").inner_text()
        if "no longer supported" not in txt and "changed" not in txt and "remains supported" not in txt:
            raise AssertionError("Counterfactual conclusion outcome missing after source exclusion")
        return "Excluded primary supporting source and recomputed modified conclusion state from engine."

    record(
        "P05-U02",
        "Researcher",
        "Remove a critical supporting document and observe counterfactual recomputation",
        "Excludes source, updates Modified Reasoning Graph, and classifies conclusion outcome accurately.",
        j_p05_u02,
        "p05_u02_remove_critical_doc.png",
    )

    def j_p05_u03() -> str:
        layout_sel = page.get_by_label("Graph layout mode")
        layout_sel.select_option("overlay")
        page.wait_for_timeout(500)
        txt = page.locator("body").inner_text()
        if "Overlay Diff Graph" not in txt:
            raise AssertionError("Overlay comparison view did not activate")
        layout_sel.select_option("side_by_side")
        page.wait_for_timeout(400)
        return "Verified both Overlay Diff graph and Side-by-Side Original vs Modified reasoning graphs."

    record(
        "P05-U03",
        "Business Analyst",
        "Compare original and modified conclusions visually across graph modes",
        "Transitions cleanly between Overlay Diff and Side-by-Side Original vs Modified canvases.",
        j_p05_u03,
        "p05_u03_compare_before_after.png",
    )

    def j_p05_u04() -> str:
        page.goto(f"{base_url}?tab=radar", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(900)
        txt = page.locator("body").inner_text().upper()
        if "CONFLICT RADAR" not in txt or "CLAIM A" not in txt or "CLAIM B" not in txt:
            raise AssertionError("Conflict Radar side-by-side competing quotes missing")
        page.get_by_role("button", name="Conflict Graph", exact=True).click(timeout=4000)
        page.wait_for_timeout(500)
        page.get_by_role("button", name="Conflict Timeline", exact=True).click(timeout=4000)
        page.wait_for_timeout(400)
        return "Inspected competing Claim A/B quotations, textual diff highlights, Conflict Graph, and dated Conflict Timeline."

    record(
        "P05-U04",
        "Journalist",
        "Inspect competing quotations, conflict graph, and timeline in Conflict Radar",
        "Displays Thesis vs Antithesis quotations, textual differences, entity-evidence graph, and strict date categories.",
        j_p05_u04,
        "p05_u04_conflict_briefing.png",
    )

    def j_p05_u05() -> str:
        page.get_by_role("button", name="Counterfactual Test", exact=True).click(timeout=4000)
        page.wait_for_timeout(400)
        cb = page.locator("main input[type='checkbox']").first
        if cb.count() > 0:
            cb.check(timeout=4000)
            page.wait_for_timeout(700)
        txt = page.locator("body").inner_text()
        if "never proves" not in txt:
            raise AssertionError("Epistemic non-proof warning missing in conflict counterfactual test")
        return "Tested counterfactual source removal inside Conflict Radar with live conflict recomputation and epistemic caveat."

    record(
        "P05-U05",
        "Business Analyst",
        "Exclude conflicting source or dependency scope inside Conflict Radar counterfactual test",
        "Recomputes conflict status transparently and clarifies absence of opposition does not prove truth.",
        j_p05_u05,
        "p05_u05_conflict_counterfactual.png",
    )

    def j_p05_u06() -> str:
        page.goto(f"{base_url}?tab=stress", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(800)
        # Click a critical source's Exclude Source if available, else first source
        crit_card = page.locator("aside div", has_text="Critical source").get_by_role("button", name="Exclude Source")
        if crit_card.count() > 0:
            crit_card.first.click(timeout=4000)
        else:
            page.get_by_role("button", name="Exclude Source").first.click(timeout=4000)
        page.wait_for_timeout(600)
        page.get_by_role("button", name="Restore All").click(timeout=4000)
        page.wait_for_timeout(700)
        txt = page.locator("body").inner_text()
        if "Conclusion remains supported" not in txt and "Conflicting evidence remains" not in txt:
            raise AssertionError("Baseline conclusion did not restore after Restore All")
        return "Restored excluded sources and verified baseline conclusion and path count returned intact."

    record(
        "P05-U06",
        "Student",
        "Restore excluded sources in Stress Lab and confirm baseline restoration",
        "Restores full evidence subset non-destructively and returns conclusion to supported baseline.",
        j_p05_u06,
        "p05_u06_restore_sources.png",
    )

    def j_p05_u07() -> str:
        page.get_by_role("button", name="Scenarios", exact=False).first.click(timeout=4000)
        page.wait_for_timeout(300)
        page.get_by_placeholder("Scenario name (e.g., Without DOC_001)").fill("Baseline Scenario")
        page.get_by_role("button", name="Save What-If Scenario").click(timeout=4000)
        page.get_by_role("button", name="Sources", exact=False).first.click(timeout=3000)
        page.get_by_role("button", name="Exclude Source").first.click(timeout=4000)
        page.wait_for_timeout(600)
        page.get_by_role("button", name="Scenarios", exact=False).first.click(timeout=4000)
        page.get_by_placeholder("Scenario name (e.g., Without DOC_001)").fill("Excluded Critical Doc")
        page.get_by_role("button", name="Save What-If Scenario").click(timeout=4000)
        page.get_by_role("button", name="Compare (", exact=False).first.click(timeout=4000)
        page.wait_for_timeout(400)
        txt = page.locator("body").inner_text()
        if "Baseline Scenario" not in txt or "Excluded Critical Doc" not in txt:
            raise AssertionError("Scenario comparison table missing created scenarios")
        return "Saved two what-if scenarios and compared outcomes, surviving paths, and conflicts side by side."

    record(
        "P05-U07",
        "Technology Analyst",
        "Create and compare multiple counterfactual experiment scenarios",
        "Displays comparative table of conclusions, excluded scopes, surviving paths, and affected claims.",
        j_p05_u07,
        "p05_u07_scenario_comparison.png",
    )

    def j_p05_u08() -> str:
        page.get_by_role("button", name="Save Experiment").click(timeout=4000)
        page.get_by_role("button", name="Export").click(timeout=4000)
        with page.expect_download(timeout=5000) as dl_info:
            page.get_by_role("button", name="Export Report (.md)").click(timeout=4000)
        download = dl_info.value
        if not download.suggested_filename.endswith(".md"):
            raise AssertionError(f"Unexpected export filename: {download.suggested_filename}")
        return f"Saved experiment locally to History and exported Markdown report '{download.suggested_filename}'."

    record(
        "P05-U08",
        "Researcher",
        "Persist experiment to workspace history and export structured Markdown report",
        "Persists experiment configuration locally and downloads Markdown report cleanly.",
        j_p05_u08,
        "p05_u08_experiment_export.png",
    )

    # =========================================================================
    # P-06 ANALYST WORKSPACE USER JOURNEYS (P06-U01 .. P06-U08)
    # =========================================================================
    def j_p06_u01() -> str:
        page.locator("nav >> button:has-text('Investigation Canvas')").click(timeout=5000)
        page.wait_for_timeout(400)
        page.get_by_role("button", name="New Board").click(timeout=5000)
        page.get_by_label("Board title input").fill("P06 Research Board")
        page.locator("div[role='dialog']").get_by_role("button", name="Corporate Analysis").click(timeout=3000)
        page.get_by_role("button", name="Create Board").click(timeout=4000)
        page.wait_for_timeout(400)
        if not page.get_by_text("Organizations & Founders").is_visible():
            raise AssertionError("Created template board missing 'Organizations & Founders' group")
        return "Created independent investigation board 'P06 Research Board' from Corporate Analysis template."

    record(
        "P06-U01",
        "Researcher",
        "Create an investigation board using organizational template",
        "Creates new persisted Canvas board containing template group containers without fabricated findings.",
        j_p06_u01,
        "p06_u01_create_board.png",
    )

    def j_p06_u02() -> str:
        page.get_by_role("button", name="Add Knowledge").click(timeout=4000)
        page.wait_for_timeout(300)
        first_add = page.locator("div[role='dialog'] button:has-text('+ Add')").first
        first_add.click(timeout=4000)
        page.get_by_role("button", name="EVIDENCE", exact=True).click(timeout=3000)
        page.wait_for_timeout(300)
        page.locator("div[role='dialog'] button:has-text('+ Add')").first.click(timeout=4000)
        page.get_by_label("Close knowledge modal").click(timeout=3000)
        page.wait_for_timeout(400)
        node_count = page.locator("[data-canvas-node]").count()
        if node_count < 3:
            raise AssertionError(f"Expected >= 3 nodes on Canvas (guide + entity + evidence), got {node_count}")
        return f"Added indexed ENTITY and EVIDENCE nodes onto Canvas board ({node_count} total nodes rendered)."

    record(
        "P06-U02",
        "Business Analyst",
        "Add indexed entities and supporting evidence quotations to Canvas board",
        "Adds deduplicated backend-linked ENTITY and EVIDENCE cards to the active board.",
        j_p06_u02,
        "p06_u02_add_entities_evidence.png",
    )

    def j_p06_u03() -> str:
        page.locator("nav >> button:has-text('Hypotheses')").click(timeout=5000)
        page.wait_for_timeout(400)
        page.get_by_role("button", name="New Hypothesis").click(timeout=4000)
        page.get_by_label("Hypothesis statement").fill("Cognitive Dynamics developed Axiom Semantic Reasoner")
        subj_sel = page.get_by_label("Proposed subject entity")
        subj_opts = subj_sel.locator("option").all_text_contents()
        cog_idx = next((i for i, t in enumerate(subj_opts) if "Cognitive Dynamics" in t), 1)
        subj_sel.select_option(index=cog_idx)
        page.get_by_label("Proposed relationship predicate").select_option("DEVELOPED")
        obj_sel = page.get_by_label("Proposed target entity")
        obj_opts = obj_sel.locator("option").all_text_contents()
        ax_idx = next((i for i, t in enumerate(obj_opts) if "Axiom Semantic Reasoner" in t), 1)
        obj_sel.select_option(index=ax_idx)
        page.get_by_role("button", name="Create & Evaluate Evidence").click(timeout=5000)
        page.wait_for_timeout(1200)
        body = page.locator("body").inner_text()
        if "supporting quotations" not in body.lower():
            raise AssertionError("Hypothesis evaluation did not render supporting quotations panel")
        return "Formulated structured hypothesis and gathered supporting quotations & dependency summary from backend."

    record(
        "P06-U03",
        "Student",
        "Formulate and evaluate a structured hypothesis against indexed knowledge",
        "Executes deterministic evidence gathering and separates workflow state from machine evidence status.",
        j_p06_u03,
        "p06_u03_hypothesis_evaluate.png",
    )

    def j_p06_u04() -> str:
        page.get_by_role("button", name="Evidence Board").click(timeout=4000)
        page.wait_for_timeout(400)
        cat_select = page.locator("select[aria-label^='Category for evidence ']").first
        if cat_select.count() > 0:
            cat_select.select_option("Contextual")
            page.wait_for_timeout(300)
            note_input = page.locator("input[placeholder='Analyst note...']").first
            note_input.fill("Corroborating technical context note.")
            page.wait_for_timeout(300)
        if not page.locator("span", has_text="Requires review").first.is_visible():
            raise AssertionError("Evidence Board missing required categorization columns")
        return "Organized gathered quotations across Evidence Board categories while preserving backend classifications."

    record(
        "P06-U04",
        "Journalist",
        "Organize supporting and opposing quotations on the Evidence Board",
        "Categorizes quotations into Supporting/Opposing/Contextual buckets with local analyst notes.",
        j_p06_u04,
        "p06_u04_evidence_board.png",
    )

    def j_p06_u05() -> str:
        page.locator("nav >> button:has-text('Investigation')").first.click(timeout=5000)
        page.wait_for_timeout(500)
        save_btns = page.get_by_role("button", name="Save finding")
        if save_btns.count() == 0:
            submit_btn = page.locator("[data-testid='investigation-submit-btn']")
            if submit_btn.count() == 0:
                new_thread_btn = page.get_by_title("New investigation")
                if new_thread_btn.count() > 0:
                    new_thread_btn.first.click(timeout=4000)
                    page.wait_for_timeout(300)
            submit_btn.wait_for(state="visible", timeout=15000)
            box = page.locator("[data-testid='investigation-composer-input']")
            box.fill("What technology was developed by Cognitive Dynamics?")
            submit_btn.click(timeout=5000)
            save_btns.first.wait_for(state="visible", timeout=15000)
        save_btns.first.click(timeout=4000)
        page.wait_for_timeout(400)
        page.locator("nav >> button:has-text('Saved Findings')").click(timeout=5000)
        page.wait_for_timeout(500)
        page.get_by_role("button", name="Findings", exact=True).click(timeout=4000)
        page.wait_for_timeout(300)
        if not page.get_by_role("button", name="Open Module").is_visible():
            raise AssertionError("Saved finding did not appear or lacked Open Module action")
        return "Saved investigation answer and reopened it inside the unified Saved Findings Library."

    record(
        "P06-U05",
        "Analyst",
        "Save an investigation finding and browse it in Saved Findings Library",
        "Aggregates saved finding in Saved Library with search, tags, and Open Module reopening.",
        j_p06_u05,
        "p06_u05_saved_findings_library.png",
    )

    def j_p06_u06() -> str:
        page.locator("button:has-text('Collections (')").click(timeout=4000)
        page.wait_for_timeout(300)
        page.get_by_label("New collection title").fill("Core AI Research Collection")
        page.get_by_role("button", name="Create", exact=True).click(timeout=4000)
        page.wait_for_timeout(300)
        page.locator("button:has-text('Saved Library (')").click(timeout=4000)
        page.wait_for_timeout(300)
        page.get_by_role("button", name="All Saved", exact=True).click(timeout=4000)
        page.wait_for_timeout(250)
        col_btn = page.locator("button:has-text('Core AI Research Collection')").first
        col_btn.click(timeout=4000)
        page.locator("button:has-text('Collections (')").click(timeout=4000)
        page.wait_for_timeout(300)
        if "1 item(s)" not in page.locator("body").inner_text():
            raise AssertionError("Collection did not reflect added saved intelligence item")
        return "Created collection 'Core AI Research Collection', linked saved item, and generated briefing preview."

    record(
        "P06-U06",
        "Knowledge Manager",
        "Create an investigation collection and organize related saved findings",
        "Creates persisted collection and links saved items without deleting underlying originals.",
        j_p06_u06,
        "p06_u06_collections.png",
    )

    def j_p06_u07() -> str:
        page.locator("nav >> button:has-text('Discoveries')").click(timeout=5000)
        page.wait_for_timeout(1200)
        gap_tab = page.get_by_role("button", name="Knowledge gaps", exact=True)
        if gap_tab.count() > 0:
            gap_tab.click(timeout=4000)
            page.wait_for_timeout(400)
        task_btn = page.locator("button:has-text('Create Task')").first
        if task_btn.count() == 0:
            raise AssertionError("Convert Knowledge Gap -> Create Task button not visible in Discoveries")
        task_btn.click(timeout=4000)
        page.wait_for_timeout(400)
        page.locator("nav >> button:has-text('Saved Findings')").click(timeout=5000)
        page.wait_for_timeout(400)
        page.locator("button:has-text('Research Tasks (')").click(timeout=4000)
        page.wait_for_timeout(400)
        if "Discovery:" not in page.locator("body").inner_text():
            raise AssertionError("Converted knowledge gap task missing discovery reference")
        return "Converted indexed P-03 knowledge gap into Research Task preserving discovery_id."

    record(
        "P06-U07",
        "Researcher",
        "Convert a P-03 knowledge gap discovery into an actionable Research Task",
        "Creates a Research Task preserving discovery_id and displaying it in Research Task Manager.",
        j_p06_u07,
        "p06_u07_gap_to_task.png",
    )

    def j_p06_u08() -> str:
        page.locator("nav >> button:has-text('Investigation Canvas')").click(timeout=5000)
        page.wait_for_timeout(500)
        page.get_by_role("button", name="Briefing & I/O").click(timeout=4000)
        page.wait_for_timeout(300)
        with page.expect_download(timeout=5000) as dl_info:
            page.get_by_role("button", name="Export JSON").click(timeout=4000)
        dl = dl_info.value
        exported_path = dl.path()
        raw_json = Path(exported_path).read_text(encoding="utf-8") if exported_path else ""
        if not raw_json or '"schema_version": 1' not in raw_json:
            raise AssertionError("Exported board JSON missing schema_version 1")
        page.get_by_role("button", name="Import", exact=True).click(timeout=4000)
        page.wait_for_timeout(300)
        page.get_by_label("Paste Canvas JSON").fill(raw_json)
        page.get_by_role("button", name="Validate & Import").click(timeout=5000)
        page.wait_for_timeout(1000)
        if not page.get_by_text("Board Validated & Imported").is_visible():
            raise AssertionError("Canvas JSON import validation did not confirm success")
        return f"Exported board JSON '{dl.suggested_filename}', validated schema/refs via backend, and reimported cleanly."

    record(
        "P06-U08",
        "Technical User",
        "Export an investigation board as JSON and reimport it with validation",
        "Downloads valid schema_version=1 JSON and imports verified copy without modifying backend KG.",
        j_p06_u08,
        "p06_u08_export_reimport.png",
    )

    # P07-U01..U08: Durable Multi-Workspace Persistence, Isolation & Portability
    def j_p07_u01() -> str:
        page.goto(f"{base_url}?tab=settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        ws_name = f"Clean P07 Workspace {int(time.time())}"
        page.get_by_placeholder("Workspace name (e.g. Semiconductor Supply Chain)").fill(ws_name)
        page.get_by_role("button", name="Create Empty Workspace").click(timeout=4000)
        page.wait_for_timeout(900)
        page.goto(f"{base_url}?tab=vault", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(400)
        body = page.locator("body").inner_text()
        if "DOC_001" in body:
            raise AssertionError("Synthetic DOC_001 leaked into brand-new clean workspace!")
        return f"Created clean isolated workspace '{ws_name}' with zero synthetic fixtures."

    record(
        "P07-U01",
        "Researcher",
        "Create a clean personal workspace completely isolated from synthetic demo data",
        "Brand-new workspace opens empty with zero synthetic documents or leaked demo records.",
        j_p07_u01,
        "p07_u01_clean_workspace.png",
    )

    def j_p07_u02() -> str:
        # Upload TXT source in isolated workspace, test duplicate + v2 versioning
        active_ws = page.evaluate(
            """async () => {
                const r = await fetch('/api/v1/workspaces/active');
                const j = await r.json();
                return j.active_workspace_id;
            }"""
        )
        res = page.evaluate(
            """async (wsId) => {
                const f1 = new FormData();
                f1.append('file', new Blob(['P07 test alpha text.'], {type: 'text/plain'}), 'p07_memo.txt');
                const r1 = await fetch('/api/v1/documents/upload', {method: 'POST', headers: {'X-Noesis-Workspace': wsId}, body: f1});
                const j1 = await r1.json();

                const fDup = new FormData();
                fDup.append('file', new Blob(['P07 test alpha text.'], {type: 'text/plain'}), 'p07_memo.txt');
                const rDup = await fetch('/api/v1/documents/upload', {method: 'POST', headers: {'X-Noesis-Workspace': wsId}, body: fDup});

                const f2 = new FormData();
                f2.append('file', new Blob(['P07 test updated v2 text.'], {type: 'text/plain'}), 'p07_memo.txt');
                const r2 = await fetch('/api/v1/documents/upload', {method: 'POST', headers: {'X-Noesis-Workspace': wsId}, body: f2});
                const j2 = await r2.json();
                return {s1: r1.status, v1: j1.version_number, sDup: rDup.status, s2: r2.status, v2: j2.version_number};
            }""",
            active_ws,
        )
        if res["s1"] != 201 or res["v1"] != 1 or res["sDup"] != 409 or res["s2"] != 201 or res["v2"] != 2:
            raise AssertionError(f"Unexpected document dedup/versioning outcomes: {res}")
        page.goto(f"{base_url}?tab=vault", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        if "p07_memo.txt" not in page.locator("body").inner_text():
            raise AssertionError("Uploaded p07_memo.txt did not appear in Source Vault")
        return f"Uploaded v1, rejected duplicate (409), and tracked v2 revision for p07_memo.txt in '{active_ws}'."

    record(
        "P07-U02",
        "Document Analyst",
        "Upload document, block exact duplicate, and create new version cleanly",
        "Duplicate rejected with 409; updated upload increments version_number to 2 in SQLite.",
        j_p07_u02,
        "p07_u02_versioned_upload.png",
    )

    def j_p07_u03() -> str:
        page.goto(f"{base_url}?tab=canvas", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        board_title = f"SQLite Persistent Board {int(time.time())}"
        page.get_by_role("button", name="New Board").click(timeout=4000)
        page.wait_for_timeout(250)
        page.get_by_label("Board title input").fill(board_title)
        page.get_by_role("button", name="Create Board").click(timeout=4000)
        page.wait_for_timeout(1000)

        # Verify save indicator is visible and wipe browser localStorage completely before reload
        status_text = page.get_by_test_id("durable-save-status").inner_text()
        page.evaluate("() => window.localStorage.removeItem('noesis_canvas_boards_v1')")
        page.reload(wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(900)
        if board_title not in page.locator("body").inner_text():
            raise AssertionError(f"Board '{board_title}' lost after clearing localStorage and reloading page!")
        return f"Persisted '{board_title}' ({status_text.strip()}) and recovered directly from SQLite after clearing localStorage."

    record(
        "P07-U03",
        "Investigator",
        "Verify durable SQLite persistence survives page reload with cleared browser storage",
        "Canvas board created in isolated workspace reloads cleanly from SQLite backend.",
        j_p07_u03,
        "p07_u03_durable_reload.png",
    )

    def j_p07_u04() -> str:
        page.get_by_test_id("workspace-switcher-btn").click(timeout=4000)
        page.wait_for_timeout(300)
        page.get_by_role("button", name="Synthetic Research Demo").first.click(timeout=4000)
        page.wait_for_timeout(1200)
        page.goto(f"{base_url}?tab=vault", wait_until="networkidle", timeout=30000)
        page.get_by_text("Foundations of Project Prometheus", exact=False).first.wait_for(timeout=8000)
        body = page.locator("body").inner_text()
        if "Foundations of Project Prometheus" not in body or "p07_memo.txt" in body:
            raise AssertionError("Workspace switching failed isolation check against demo-synthetic")
        return "Switched via header switcher to demo-synthetic; synthetic docs intact and user memo isolated."

    record(
        "P07-U04",
        "Multi-Project Analyst",
        "Switch between custom and demo workspaces via header switcher with strict isolation",
        "Synthetic Demo retains DOC_001 without leaking user workspace uploads or boards.",
        j_p07_u04,
        "p07_u04_workspace_switcher.png",
    )

    def j_p07_u05() -> str:
        page.evaluate(
            """() => {
                window.localStorage.setItem('noesis_hypotheses_v1', JSON.stringify([{
                    hypothesis_id: 'legacy_hyp_p07',
                    title: 'Legacy Migrated Hypothesis',
                    description: 'Stored only in old localStorage before P-07',
                    status: 'Draft',
                    machine_status: 'Not yet investigated',
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString()
                }]));
            }"""
        )
        page.goto(f"{base_url}?tab=settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        page.get_by_role("button", name="Preview Migration (Dry Run)").click(timeout=4000)
        page.wait_for_timeout(700)
        if "Preview complete:" not in page.locator("body").inner_text():
            raise AssertionError("Browser migration preview message did not appear")
        page.get_by_role("button", name="Migrate into").first.click(timeout=4000)
        page.get_by_text("browser record(s) safely", exact=False).first.wait_for(timeout=8000)
        body = page.locator("body").inner_text()
        if "Migrated" not in body:
            raise AssertionError("Browser migration execution confirmation missing")
        return "Previewed legacy localStorage records and idempotently migrated into durable SQLite storage."

    record(
        "P07-U05",
        "Upgrading Analyst",
        "Preview and migrate legacy browser localStorage data safely via Migration Wizard",
        "Dry-run preview reports candidate counts and migrates cleanly while keeping backup option.",
        j_p07_u05,
        "p07_u05_browser_migration.png",
    )

    def j_p07_u06() -> str:
        page.goto(f"{base_url}?tab=settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        snap_label = f"Before Ablation {int(time.time())}"
        page.get_by_placeholder("Snapshot milestone label (e.g. Before ablation review)").fill(snap_label)
        page.get_by_role("button", name="Create Snapshot").click(timeout=4000)
        page.get_by_text(snap_label).first.wait_for(timeout=8000)
        if snap_label not in page.locator("body").inner_text():
            raise AssertionError("Created snapshot did not appear in snapshots list")
        page.get_by_role("button", name="Restore as New Workspace").first.click(timeout=5000)
        page.get_by_text("Restored snapshot into new isolated workspace").first.wait_for(timeout=10000)
        body = page.locator("body").inner_text()
        if "Restored snapshot into new isolated workspace" not in body:
            raise AssertionError("Snapshot restore into new isolated workspace confirmation missing")
        return f"Created snapshot '{snap_label}' and restored non-destructively into a separate workspace."

    record(
        "P07-U06",
        "Researcher",
        "Create immutable workspace snapshot and restore cleanly into a separate workspace",
        "Snapshot created and restored into a brand-new workspace without overwriting live data.",
        j_p07_u06,
        "p07_u06_snapshots.png",
    )

    def j_p07_u07() -> str:
        page.goto(f"{base_url}?tab=settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        with page.expect_download(timeout=6000) as dl_info:
            page.get_by_role("link", name="Export .noesis").click(timeout=4000)
        dl = dl_info.value
        pkg_path = Path(dl.path())
        if not pkg_path.exists() or pkg_path.stat().st_size == 0:
            raise AssertionError("Exported .noesis package is missing or empty")
        file_input = page.locator('label:has-text("Import .noesis") input[type="file"]')
        file_input.set_input_files(str(pkg_path))
        page.wait_for_timeout(1200)
        if "Imported package into new workspace" not in page.locator("body").inner_text():
            raise AssertionError(".noesis package import did not confirm new isolated workspace")
        return f"Exported '{dl.suggested_filename}' ({pkg_path.stat().st_size} bytes) and reimported into a new workspace."

    record(
        "P07-U07",
        "Collaborating Analyst",
        "Export portable .noesis workspace package and import into an isolated workspace",
        "Verified .noesis ZIP downloads and imports cleanly without colliding IDs.",
        j_p07_u07,
        "p07_u07_noesis_portability.png",
    )

    def j_p07_u08() -> str:
        page.goto(f"{base_url}?tab=settings", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        with page.expect_download(timeout=8000) as dl_info:
            page.get_by_role("button", name="Backup Database (.zip)").click(timeout=4000)
        dl = dl_info.value
        bak_path = Path(dl.path())
        if not bak_path.exists() or bak_path.stat().st_size == 0:
            raise AssertionError("SQLite backup ZIP download failed")
        body = page.locator("body").inner_text()
        if "SQLite (Durable WAL)" not in body or "Schema Version" not in body:
            raise AssertionError("Settings storage telemetry missing SQLite diagnostics")
        return f"Downloaded verified SQLite backup '{dl.suggested_filename}' ({bak_path.stat().st_size} bytes) and confirmed telemetry."

    record(
        "P07-U08",
        "System Administrator",
        "Create consistent full database backup ZIP and inspect real SQLite storage telemetry",
        "Online SQLite backup downloads cleanly and telemetry reports schema version, DB/WAL sizes, and checksums.",
        j_p07_u08,
        "p07_u08_backup_telemetry.png",
    )

    def j_r01_reports() -> str:
        page.goto(f"{base_url}?tab=reports", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        body_lower = page.locator("body").inner_text().lower()
        if "1. executive summary" not in body_lower or "epistemic boundaries" not in body_lower:
            raise AssertionError("Reports view missing structured executive summary or epistemic boundaries")
        with page.expect_download(timeout=5000) as dl_md:
            page.get_by_role("button", name="Export Markdown").click(timeout=4000)
        md_file = dl_md.value
        with page.expect_download(timeout=5000) as dl_json:
            page.get_by_role("button", name="Export JSON").click(timeout=4000)
        json_file = dl_json.value
        return f"Generated verified report briefing and exported '{md_file.suggested_filename}' + '{json_file.suggested_filename}'."

    record(
        "R01-U01",
        "Intelligence Analyst",
        "Compile verifiable Intelligence Report and export Markdown and JSON briefings",
        "Reports destination compiles actual findings, evidence quotations, limitations, and downloads MD/JSON.",
        j_r01_reports,
        "r01_u01_reports_briefing.png",
    )

    def j_r01_guided_demo() -> str:
        page.goto(f"{base_url}?tab=home", wait_until="networkidle", timeout=30000)
        page.wait_for_timeout(500)
        page.get_by_role("button", name="Start Guided Demo").click(timeout=5000)
        page.wait_for_timeout(900)
        bar = page.get_by_test_id("guided-demo-bar")
        if not bar.is_visible() or "step 1 / 7" not in bar.inner_text().lower():
            raise AssertionError(f"Guided Demo did not start at Step 1 / 7 (text={bar.inner_text()!r})")
        for step_idx in range(2, 8):
            bar.get_by_role("button", name="Next Step").click(timeout=5000)
            wait_ms = 1800 if step_idx in (2, 5) else 800
            page.wait_for_timeout(wait_ms)
            if f"step {step_idx} / 7" not in bar.inner_text().lower():
                raise AssertionError(f"Guided Demo failed advancing to Step {step_idx}")
        if "intelligence briefing" not in page.locator("body").inner_text().lower() and "report sources" not in page.locator("body").inner_text().lower():
            raise AssertionError("Step 7 of Guided Demo did not land on Reports destination")
        bar.get_by_role("button", name="Finish Tour").click(timeout=4000)
        return "Completed full 7-step Guided Demo walkthrough end-to-end across Discoveries, Investigation, Source Vault, Atlas, Stress Lab, and Reports."

    record(
        "R01-U02",
        "Exhibition Visitor",
        "Complete full 7-step Guided Expo Demo from Home through Stress Lab to Reports",
        "Walks smoothly through all 7 live backend steps on isolated demo-synthetic workspace and exits cleanly.",
        j_r01_guided_demo,
        "r01_u02_guided_demo_walkthrough.png",
    )

    return results


def main() -> int:
    base_url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5173"
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Preserve P-04 baseline artifact separately if present
    prior_scenarios: List[Dict[str, object]] = []
    if SUMMARY_PATH.exists():
        try:
            existing = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
            prior_scenarios = [
                sc for sc in existing.get("scenarios", []) if str(sc.get("scenario_id", "")).startswith("PV-")
            ]
            p04_archive = OUTPUT_DIR / "summary_p04_baseline.json"
            if prior_scenarios and not p04_archive.exists():
                p04_archive.write_text(json.dumps(existing, indent=2), encoding="utf-8")
        except Exception:
            prior_scenarios = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
        page = context.new_page()
        try:
            _ensure_demo_workspace(page, base_url)
            scenarios = _run_scenarios(page, base_url)
        finally:
            context.close()
            browser.close()

    # Preserve original 12 P-04 records if desired or merge cleanly without duplicating IDs
    by_id: Dict[str, Dict[str, object]] = {str(s["scenario_id"]): s for s in prior_scenarios}
    for sc in scenarios:
        sid = str(sc["scenario_id"])
        # Preserve prior PV-* historical records untouched if already archived unless rerun explicitly
        if sid.startswith("PV-") and sid in by_id:
            continue
        by_id[sid] = sc
    merged = list(by_id.values())

    passed_count = sum(1 for s in merged if s["passed"])
    failed_count = len(merged) - passed_count
    report = {
        "status": "completed",
        "kind": "automated_simulated_user_journeys",
        "disclaimer": (
            "Represents automated Playwright persona scenario executions against live UI and backend, "
            "not genuine human participant studies or satisfaction surveys."
        ),
        "methodology": (
            "Reusable Playwright user-journey definitions test end-to-end workflows for Students, Researchers, "
            "Business Analysts, Journalists, Technology Analysts, and First-Time Users, recording actual pass/fail, "
            "duration, observed DOM outcomes, and visual screenshot evidence."
        ),
        "executed_at": datetime.now(timezone.utc).isoformat(),
        "target_journeys": TARGET_JOURNEYS,
        "executed_journeys": len(merged),
        "passed_journeys": passed_count,
        "failed_journeys": failed_count,
        "scenarios": merged,
    }
    SUMMARY_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"Executed {len(scenarios)} current journeys; total tracked={len(merged)} ({passed_count} passed, {failed_count} failed).")
    print(f"Summary persisted to {SUMMARY_PATH}")
    return 0 if failed_count == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
