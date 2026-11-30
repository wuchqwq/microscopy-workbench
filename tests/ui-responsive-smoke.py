#!/usr/bin/env python3
"""Optional real-Chromium layout smoke against a running isolated Inspector.

Run with Python Playwright installed and MICROSCOPY_PANEL_URL set to the local
Inspector URL (including its fragment). This changes only local view/panel
presentation, so use a disposable synthetic workspace, not a real project.
It is not a clean-install, save/reopen/export, or scientific validation test.
"""
import json
import os
from playwright.sync_api import sync_playwright

url = os.environ['MICROSCOPY_PANEL_URL']
executable = os.environ.get('MICROSCOPY_CHROMIUM_EXECUTABLE')


def within(inner, outer, tolerance=1):
    return (inner['x'] >= outer['x'] - tolerance
            and inner['y'] >= outer['y'] - tolerance
            and inner['x'] + inner['width'] <= outer['x'] + outer['width'] + tolerance
            and inner['y'] + inner['height'] <= outer['y'] + outer['height'] + tolerance)


with sync_playwright() as playwright:
    options = {'headless': True}
    if executable:
        options['executable_path'] = executable
    browser = playwright.chromium.launch(**options)
    for width in (1280, 960, 760):
        context = browser.new_context(viewport={'width': width, 'height': 800})
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url, wait_until='domcontentloaded')
        page.wait_for_function("document.querySelector('#source-name').textContent !== '正在读取图像来源…'", timeout=30000)
        page.locator('#fit').click(timeout=30000)
        page.wait_for_timeout(300)
        header = page.locator('.workbench-header').bounding_box()
        viewport = page.locator('#viewport').bounding_box()
        canvas = page.locator('#canvas').bounding_box()
        assert header and viewport and canvas, f'{width}: missing header or image'
        assert header['y'] + header['height'] <= viewport['y'] + 1, f'{width}: header overlaps canvas'
        assert within(canvas, viewport), f'{width}: fit did not bring canvas inside viewport'
        for selector in ('#workspace-save', '#workspace-save-status', '#export'):
            element = page.locator(selector)
            assert element.is_visible(), f'{width}: {selector} not visible'
            box = element.bounding_box()
            assert box and within(box, header), f'{width}: {selector} outside header'
        status = page.locator('#workspace-save-status').evaluate(
            '(e) => ({client:e.clientWidth, scroll:e.scrollWidth, font:parseFloat(getComputedStyle(e).fontSize)})')
        assert status['scroll'] <= status['client'] + 1, f'{width}: save status clipped: {status}'
        assert status['font'] >= 12, f'{width}: save status too small: {status}'
        assert not errors, f'{width}: page errors: {errors}'
        print(json.dumps({'width': width, 'height': 800, 'canvas': canvas,
                          'viewport': viewport, 'save_status': page.locator('#workspace-save-status').inner_text(),
                          'result': 'PASS'}, ensure_ascii=False), flush=True)
        context.close()
    browser.close()
