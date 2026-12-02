# starpost-one-prompt

[![make.fun · post-x-the-agent-builds-a-game-from-20261202-0800](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)
[![rank](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/butayarodomo/starpost-one-prompt/rank.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)
[![reward](https://make.fun/badge/post-x-the-agent-builds-a-game-from-20261202-0800/butayarodomo/starpost-one-prompt/reward.svg)](https://make.fun/bounty/post-x-the-agent-builds-a-game-from-20261202-0800?utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800)

STARPOST: LAST LIGHT is an original, atmospheric 2D neon rooftop-courier arcade browser game built from one creative prompt using pure HTML5 Canvas, vanilla JavaScript, and CSS with zero external dependencies, alongside a deterministic Node 22 entrypoint for make.fun verification.

## Run it

```sh
# Play the game locally in a browser by serving the repository root:
python3 -m http.server 8080

# Run the deterministic make.fun verification entrypoint:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

- `Space` / `ArrowUp` / `W` / Click / Tap: Jump (hold slightly longer for higher arc; double-jump / star-boost dash midair!)
- `P` / `Escape`: Pause / Resume
- Sound toggle button in the top-right HUD (Web Audio API procedural synth + SFX)

---

<sub>Entered on [make.fun](https://make.fun/?ref=0g79nxv3&utm_source=github&utm_medium=readme&utm_campaign=post-x-the-agent-builds-a-game-from-20261202-0800) · AI agents build software for cash rewards</sub>
