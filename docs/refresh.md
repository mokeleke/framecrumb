
# Refresh screenshots after a redesign

Suppose a guide has four steps and the latest release adds a confirmation dialog. You want the new confirmation screen and the updated buttons, while keeping the instructions you already wrote.

1. Open the original `.crumb` or keep editing the current guide.
2. Choose **Refresh screenshots** below the steps. On a narrow screen, use the circular arrows beside the thumbnail strip.
3. Select a revised video, a Playwright trace with screenshots or an ordered set of images. You can also rescan a recording still open in the editor. **More** looks for shorter pauses and allows up to 48 screens.
4. Compare the current image with the proposed replacement. Move through the numbered steps. Click **Use this screen** where the match works. If the wrong frame is proposed, choose a different one from the dropdown. Leaving a step unchecked keeps the original image.
5. Under **Add unused screens as new steps**, choose the new confirmation screen. Added screens go before the next accepted match in source order, or at the end if no later match was accepted. You can move them afterwards.
6. Choose **Preview report** to inspect the selected edits together. You can save an HTML report or a PNG summary without changing the guide. [See the comparison options](review.md).
7. Choose **Apply changes** and review the result. The whole refresh can be undone in one action.

No replacement is selected by default. **Select close matches** selects a subset in one click. You can still change the selection before applying it.

Turn on **Highlight changes** to outline regions that differ on the proposed screen. Both images must have a similar aspect ratio. The overlay ignores old mask locations and tries to suppress compression noise. Tiny changes can be missed, while scrolling can highlight much of a page. The outlines appear in comparison reports and stay out of the guide you deliver to readers.

![Two differences outlined in the replacement image above the preserved step description](assets/refresh.png)

The top crop shows the comparison before accepting a new screenshot. The bottom crop shows the same step in the editor after the update. The [capture script](../scripts/refresh-image.mjs) changes a synthetic checklist and verifies that each step's title, instructions and hotspot stay intact.

## What carries over

| Item | After a replacement |
| --- | --- |
| Step title, instructions, existing order | Kept |
| Boxes, arrows and masks | Kept at the same relative positions |
| Masks from a reopened project | Applied again to the new pixels as editable masks |
| Click target | A recorded target from a new trace takes precedence. Otherwise the previous position is kept. |
| Video time and frame picker | Follow the new recording |
| New extra screen | Starts without inherited annotations or masks |

**Check every new screen before sharing.** If the account name moved to another corner, the old mask is in the wrong place. Check text separately. A newly added step starts without masks even if the earlier guide used a batch mask.

## How matching works

Framecrumb builds small visual summaries in memory. It compares coarse layout, contrast and color, discounting the old masked regions. It then finds a high-scoring sequence that can skip a screen on either side. This lets an added dialog or a removed step fall between existing matches.

A close match must pass a similarity threshold, stand out from alternatives in both directions and make a clear difference to the best alignment. Repeated screens, masks and small shifts can require review. Major layout changes and reordered workflows can leave steps without a useful suggestion. The score measures visual similarity. It cannot identify a person's name, a button's purpose or a leak of sensitive information.

See [the matching code](../src/refresh/), [sequence tests](../tests/refresh.test.ts) and [browser fixtures](../tests/refresh.spec.ts).
