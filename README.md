# BandLab Backup

Save all your own BandLab projects to your computer, then play and edit them without BandLab.

![The editor with drums, piano and bass tracks, and the mastering styles](docs/editor.jpg)

It has two parts:

- **The exporter** is a browser extension. It saves your projects: original recordings, notes, final songs, each track with its effects, cover pictures and lyrics.
- **The studio** runs on your computer. You can listen to your songs, queue them up, edit them, record new parts and export.

This is an unofficial project. It is not made or supported by BandLab. Use it only with your own account and your own projects.

## What you need

- Opera GX, Chrome, Edge, Brave or another Chromium browser.
- [Python 3](https://www.python.org/downloads/), which is free. Nothing else to install.
- Enough free space. As a guide, 128 projects took 5.3 GB.

## 1. Download

Press **Code**, then **Download ZIP**, and unzip it somewhere you will keep it.

## 2. Back up your projects

1. Open your browser's extensions page: `opera://extensions`, `chrome://extensions` or `edge://extensions`.
2. Turn on **Developer mode**.
3. Press **Load unpacked** and choose the `opera-gx-exporter` folder.
4. Log in at bandlab.com in the same browser.
5. Open **BandLab Backup** from the extensions menu and press **Find my projects**.
6. Press **Choose folder** and pick an empty folder. If you make one called `my-projects` next to `studio`, the studio finds it by itself.
7. Press **Test one project**. If it says 1 complete, press **Back up selected**.

Keep the tab open until it says Finished. If it stops, run it again with the same folder: finished files are skipped.

Don't delete anything from BandLab until you have checked your backup and made a second copy.

## 3. Open the studio

- **Windows:** double-click `Start Studio.bat`.
- **Mac or Linux:** run `sh start-studio.sh`. This has not been tested yet.

The studio opens in your browser. Keep the black window open while you use it. If your songs don't show, press **Choose folder**.

## What the studio can do

| | |
|---|---|
| **Listen** | Waveform player with replay, repeat, shuffle, lyrics and a queue you can reorder |
| **Arrange** | Move, trim, split, loop, copy, fade and reverse clips, with undo |
| **Voice** | Record with a count-in, AutoPitch in 8 styles, vocal presets including Punchy Rap and Vocal Octaver |
| **Instruments** | 15 instruments and drum kits, note editor, on-screen keys, MIDI keyboard |
| **Beats** | Ready-made trap, drill, boom bap, house, reggaeton, Afrobeat, rock and lo-fi patterns |
| **Mix** | Volume, pan, volume lines, 14 effects, 8 mastering styles with tone and intensity |
| **Devices** | Choose your microphone and headphones, test the level, hear yourself, measure and fix recording delay |
| **Keep** | Autosave, earlier versions, project copies, WAV export of the song or each track |

Press **?** in the studio for help and keyboard shortcuts.

## What to expect

- Tracks you don't change use the sound BandLab rendered, so they stay the same. If you change a clip's pitch, speed or notes, it switches to your original recording or to the studio's own instruments, which sound different.
- BandLab's effects and mastering are recreated, not copied. Punchy Rap, Vocal Octaver, Universal, Fire and Clarity were tuned by comparing with real BandLab renders. The others are close in style only.
- It doesn't include BandLab's loop library, its exact instruments and effects, its AI tools, or working on a song together online.
- If BandLab changes its website, the exporter may stop working until it is updated.

## Privacy

- The exporter uses the login already in your browser. It sends it only to bandlab.com, and never saves it.
- The studio can only be reached from your own computer, and it doesn't send your music anywhere.
- Your backup files are never changed. Edits are saved next to them.
- `.gitignore` keeps songs out of Git. If you upload by dragging files onto GitHub's website, `.gitignore` is **not** used, so never drag your `my-projects` folder.

## Credits

Created by **Darknosy**, with help from AI. BandLab Backup is free and open source. If you share it, please link back to [https://github.com/darknosy/bandlab-backup](https://github.com/darknosy/bandlab-backup) so people can find updates.

## License

MIT. See [LICENSE](LICENSE).
