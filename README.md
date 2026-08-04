# Posting Companion for 4chan X

A lightweight companion userscript for official 4chan X.

## Features

- Configurable global posting delay
- Weighted or uniform randomized delay range
- Queued submission while the delay is active
- Automatic submission when the delay expires
- Cross-tab and browser-restart persistence
- Dynamic Tampermonkey menu checkmarks
- Draggable settings window with saved position
- No page-wide DOM observer
- No idle polling
- No telemetry or analytics

## Requirements

- Tampermonkey
- Official 4chan X enabled

## Installation

1. Keep official 4chan X installed and enabled.
2. Open `posting-companion-for-4chan-x.user.js`.
3. Approve installation in Tampermonkey.
4. Disable or remove older development builds of this companion.

## Tampermonkey menu

Open the Tampermonkey toolbar menu while viewing a supported board.

- ⚙ Settings
- ☑/☐ Human Posting Delay
- ☑/☐ Delay Bypass
- 🗑 Clear Active Timer

## Defaults

- Human Posting Delay: enabled
- Delay Bypass: disabled
- Queue while waiting: enabled
- Submit countdown: enabled
- Weighted delay: enabled
- Delay range: 31–45 seconds

## Settings window

The settings window can be moved by dragging its title bar. Its position is saved locally. Use **Reset window position** if needed.

## Privacy

The script stores settings and timer state locally through Tampermonkey. It does not transmit telemetry, analytics, or stored settings.

## Compatibility

The script listens for 4chan X posting events and otherwise remains independent of 4chan X internals. Major upstream changes may require compatibility updates.

## Independence

This project is an independent companion and is not affiliated with 4chan or the 4chan X project.
