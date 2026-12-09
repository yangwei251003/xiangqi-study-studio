"""Run against a built preview with Python Playwright and Chromium installed."""
import argparse
from playwright.sync_api import sync_playwright


def check(browser, url, stall):
    context = browser.new_context(reduced_motion="reduce")
    page = context.new_page()
    context.add_init_script("""
        localStorage.setItem("yiyan:board-settings",JSON.stringify({
          reduced:true, demoVoice:false, coachVoice:false
        }));
        window.impacts=[];
        new MutationObserver(records=>{
          for (const {target} of records)
            if(target.id==="boardhost" && target.dataset.phase==="impact")
              impacts.push(performance.now());
        }).observe(document,{subtree:true,attributes:true,attributeFilter:["data-phase"]});
    """ + ("""
        Worker.prototype.postMessage = function() {};
    """ if stall else ""))
    page.goto(url)
    page.wait_for_selector("#boardhost canvas")
    # This command uses the same entry point as the footer on the published site.
    page.locator('[data-act="duel"]:visible').first.click()
    board = page.locator("#boardhost canvas")
    page.locator('[data-act="hint"]:visible').first.click()
    page.wait_for_selector('#boardhost[data-preview]', timeout=5000)
    page.wait_for_selector('#boardhost[data-preview]', state="detached")
    assert page.locator("#seek").input_value() == "0"
    assert "箭头" in page.locator("#boardhost").get_attribute("aria-label")
    assert page.evaluate("impacts.length") >= 1
    page.evaluate("impacts=[]")
    page.locator('[data-act="restart"]:visible').first.click()
    if stall:
        page.locator('[data-act="hint"]:visible').first.click()
    for key in ["ArrowRight"] * 3 + ["ArrowUp"] * 2 + ["Enter"] + ["ArrowLeft"] * 3 + ["Enter"]:
        board.press(key)
    page.wait_for_function("document.querySelector('#seek').value==='2'")
    page.wait_for_function("document.querySelector('#boardhost').dataset.phase==='idle'")
    assert page.evaluate("impacts.length") >= 2
    assert not page.locator(".hintbox").count()
    context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--channel", help="An installed browser channel, for example msedge")
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel)
        for stall in [False, True]:
            check(browser, args.url, stall)
        browser.close()
    print("Guidance preview, real move, reply and worker-stall regression passed.")
