<h1 align="center">Deepdiver TS CLI</h1>
<p align="center">Strands Agents TypeScript SDK ベースの対話型CLI</p>

<p align="center">
  <a href="README_JP.md"><img src="https://img.shields.io/badge/ドキュメント-日本語-white.svg" alt="JA doc"/></a>
  <a href="README.md"><img src="https://img.shields.io/badge/english-document-white.svg" alt="EN doc"/></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white" alt="Node 20+"/>
  <img src="https://img.shields.io/badge/pnpm-9%2B-F69220?logo=pnpm&logoColor=white" alt="pnpm 9+"/>
  <img src="https://img.shields.io/badge/typescript-5.x-3178C6?logo=typescript&logoColor=white" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/strands-agents-2B6CB0" alt="Strands Agents"/>
  <img src="https://img.shields.io/badge/opentui-supported-111827" alt="OpenTUI"/>
</p>

## ✨ Features

- 対話CLI（`readline` / `OpenTUI`）
- スラッシュコマンド補完（`/`）
- Skills 補完（`$`）
- MCP サーバー読込（`~/.deepdiver/<agent>/mcp.json`）
- エージェントプロファイル（`~/.deepdiver/<agent>/AGENT.md`）
- Subagents 実行と runs 履歴
- ツール実行の承認フロー（`/approve on|off`）

## 🖼️ Screenshot

![OpenTUI Screenshot](./assets/screen.png)

## ✅ Requirements

- Node.js 20+
- pnpm 9+
- OpenTUIを使う場合: Bun 1.3+

## 📦 Install

```bash
cd ts-cli
pnpm install
```

## 🚀 Quick start

```bash
# OpenTUI UI (default)
pnpm run dev -- --agent agent

# readline UI
pnpm run dev:readline -- --agent agent

# one-shot
pnpm run dev -- --agent agent --prompt "/model"
```

## 🛠️ Build and run

```bash
pnpm run build
pnpm start -- --agent agent
```

`pnpm start` は OpenTUI を既定で起動します（Bun runtime）。
readline を使いたい場合:

```bash
pnpm run start:readline -- --agent agent
```

`build` 後はローカルbinも使えます（既定: OpenTUI）。

```bash
pnpm exec deepdiver-ts --agent agent
```

readline を明示する場合:

```bash
DEEPDIVER_UI=readline pnpm exec deepdiver-ts --agent agent
```

`deepdiver-ts` を直接実行したい場合は、グローバルリンクを作成します。

```bash
pnpm run build
pnpm link --global
deepdiver-ts --agent agent
```

## ⚙️ Model configuration

`.env` は自動ロードされます（上書き有効）。

例:

```env
STRANDS_MODEL_PROVIDER=openai
OPENAI_API_KEY=***
OPENAI_BASE_URL=https://api.example.com/v1
OPENAI_MODEL_ID=gpt-4o-mini
STRANDS_MODEL_CONFIG='{"params":{"extra_body":{"thinking":{"type":"disabled"}}}}'
```

主な環境変数:

- `STRANDS_MODEL_PROVIDER` (`openai` / `bedrock`)
- `OPENAI_API_KEY`
- `OPENAI_BASE_URL`
- `OPENAI_MODEL_ID`
- `STRANDS_MODEL_CONFIG` (JSON文字列)

## 🧭 CLI commands

コマンドモード:

```bash
node dist/main.js help
node dist/main.js list
node dist/main.js model --agent agent
node dist/main.js mcp list --agent agent
node dist/main.js skills --agent agent
node dist/main.js subagents list
```

対話中スラッシュコマンド:

- `/help`
- `/approve`, `/approve on`, `/approve off`
- `/model`
- `/mcp`, `/mcp list`
- `/skills`, `/skills <name|number>`
- `/theme`, `/theme list`, `/theme <name>`
- `/subagents`, `/subagents runs [limit]`
- `/subagents <name> <task>`
- `/subagents resume <run_id> <name> <task>`
- `/clear`
- `/exit`, `/quit`

補足:

- `!<command>` でシェル実行（例: `!git status`）

## ⌨️ OpenTUI key bindings

- `Enter`: 送信
- `Ctrl+J`: 改行
- `Tab`: 補完確定
- `Esc`: 補完を閉じる / 承認拒否
- ツール承認時: `y` or `Enter` で許可、`n` or `Esc` で拒否

## 🔧 Runtime options (env)

- `DEEPDIVER_UI=opentui|readline` (デフォルト: opentui)
- `DEEPDIVER_TOOL_MODE=auto|full|minimal` (default: `full`)
- `DEEPDIVER_VENDED_TOOLS=all|safe|none` (default: `all`)
- `DEEPDIVER_AUTO_APPROVE=1` (ツール承認を自動化)
- `DEEPDIVER_LATENCY_LOG=1`
- `DEEPDIVER_THEME=dark|white|gray|mono|monokai`
- `DEEPDIVER_BASH_TIMEOUT_MS=120000`

## 🧰 Strands Community Tools について

- `https://github.com/strands-agents/tools` は公式ドキュメント上 **Python-only package**（`strands-agents-tools`）です。
- TypeScript CLI では直接同梱されないため、利用する場合は MCP サーバーとして接続してください（`~/.deepdiver/<agent>/mcp.json`）。
- TypeScript 側の標準同梱は vended tools（`bash`, `file_editor`, `http_request`, `notebook`）です。

## 📁 Data locations

- Agent profile: `~/.deepdiver/<agent>/`
- Agent instructions (TypeScript): `~/.deepdiver/<agent>/AGENT-TS.md`
- Agent instructions (legacy fallback): `~/.deepdiver/<agent>/AGENT.md`
- MCP config: `~/.deepdiver/<agent>/mcp.json`
- Skills (user): `~/.deepdiver/<agent>/skills/`
- Skills (project): `<repo>/.deepdiver/skills/`
- Subagents (user): `~/.deepdiver/subagents/`
- Subagents (project): `<repo>/.deepdiver/subagents/`

## 🧪 Test

```bash
pnpm test
```
