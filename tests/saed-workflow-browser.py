"""Optional real Chromium check of the synthetic, already-saved SAED workflow.

Invoked by saed-workflow-smoke.mjs while its isolated Panel serves requests.
Only opens/edits local form drafts; it does not submit another scientific write.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = os.environ["MICROSCOPY_PANEL_URL"]
executable = os.environ.get("MICROSCOPY_CHROMIUM_EXECUTABLE")
screenshots = os.environ.get("MICROSCOPY_SAED_SCREENSHOTS")

with sync_playwright() as playwright:
    options = {"headless": True}
    if executable:
        options["executable_path"] = executable
    browser = playwright.chromium.launch(**options)
    try:
        for width in (1280, 760):
            context = browser.new_context(viewport={"width": width, "height": 800})
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_function("document.querySelector('#source-name').textContent !== '正在读取图像来源…'")
            page.get_by_role("button", name="衍射标定", exact=True).click()
            page.locator("#open-saed-workflow").click()
            dialog = page.locator("#saed-dialog")
            expect(dialog).to_be_visible()
            expect(page.locator("#saed-results")).to_contain_text("当前参数下的分析已完成")
            expect(page.locator("#saed-results")).to_contain_text("反射测量")
            expect(page.locator("#saed-results")).to_contain_text("90")
            expect(page.locator("#saed-results .saed-overlay")).to_be_visible()
            expect(page.locator("#saed-export")).to_be_enabled()
            page.locator("#saed-load-spots").click()
            expect(page.locator("#saed-spots-mode")).to_have_value("manual")
            expect(page.locator("#saed-spots")).to_have_value("A 68 48\nB 48 68\nC 68 68")
            page.locator("#saed-center-mode").select_option("auto")
            expect(page.locator("#saed-auto-center-note")).to_be_visible()
            page.locator("#saed-center-mode").select_option("stored")
            expect(page.locator("#saed-auto-center-note")).to_be_hidden()
            page.locator("#saed-index-enabled").check()
            expect(page.locator("#saed-index-options")).to_be_visible()
            page.locator("#saed-model-p").check()
            page.locator("#saed-model-fcc").uncheck()
            page.locator("#saed-model-bcc").uncheck()
            box = dialog.bounding_box()
            assert box and box["x"] >= -1 and box["x"]+box["width"] <= width+1, box
            assert not errors, errors
            if screenshots:
                Path(screenshots).mkdir(parents=True, exist_ok=True)
                dialog.evaluate("element => element.scrollTop = 0")
                page.screenshot(path=str(Path(screenshots)/f"saed-{width}.png"))
            page.locator("#close-saed-workflow").click()
            expect(dialog).to_be_hidden()
            print(json.dumps({"result": "PASS", "browser": "Chromium", "width": width,
                              "saved_result_rendered": True, "manual_revision_form": True,
                              "scientific_write_submitted": False}), flush=True)
            context.close()
    finally:
        browser.close()
