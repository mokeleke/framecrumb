
# Import timed instructions

Use subtitles from the same cut of the video. Framecrumb reads local UTF-8 SRT and WebVTT files up to 4 MiB. You can try the [ten-second recording and subtitles](../examples/recording/). Audio is not transcribed.

1. Open the video and select a step from that recording.
2. Choose **Subtitles** in the toolbar. On a small screen, look for the captions icon.
3. Choose a subtitle file. Review each proposed instruction. Existing instructions are shown alongside their possible replacements and left unchecked.
4. Deselect anything you do not want, then apply the instructions. Undo reverses the whole edit.

The [CLI](cli.md#turn-subtitles-into-instructions) uses the same timing rules with `--captions FILE`. A `note` you supply in JSON always takes precedence over the matched text.

## Timing rules

The editor groups frames by recording, then sorts them by timestamp for matching. It returns the suggestions to their current positions in the guide. If you duplicated a step, only the first copy at that timestamp receives a suggestion.

Each cue is assigned to the frame closest to the midpoint of the cue. A tie goes to the earlier frame. Cues more than 12 seconds outside the first or last frame, or whose midpoints are more than 30 seconds from the nearest frame, are left unmatched. Check the unmatched count if the subtitle file has a lead-in, follows an earlier edit or uses a different time origin.

Rolling captions often repeat earlier words. The importer tries to keep just the new text. Markup is reduced to plain text and long suggestions are clipped at 2,000 characters with a warning. A single short instruction can act as the exported heading if you leave the step title empty.

**Read the text before you publish.** Image masks have no effect on subtitles, titles or instructions. Only applied text is saved. The source subtitle file is not embedded in the project or guide.
