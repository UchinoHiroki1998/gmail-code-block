# Gmail Code Block

Gmail の作成画面でコードを直接書き、シンタックスハイライト付きのコードブロックとして本文に挿入する Chrome 拡張機能です。

## インストール

1. Chrome で `chrome://extensions` を開く
2. 右上の「デベロッパーモード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」でこの `gmail-code-block` フォルダを選ぶ
4. 開いている Gmail のタブを再読み込みする

## 使い方

- 作成画面・返信画面の下部にあるアイコン列（添付・リンク・絵文字…）の最後に `</>` ボタンが追加されるので、それを押す
  （または本文にカーソルがある状態で `⌘+Shift+K` / `Ctrl+Shift+K`）
- 新規作成・返信・転送のどの画面でも使える
- エディタにコードを書くか貼り付けて「挿入」（`⌘+Enter` / `Ctrl+Enter`）
- 挿入済みのブロックの中にカーソルを置いて開くと、そのブロックを編集できる
- 受信・送信済みのメールでは、コードブロックの右上にコピーボタンが出る。押すとインデントを半角スペースに戻したコードがコピーされる（拡張機能を入れている人だけに出る）

### エディタ

| 操作 | 内容 |
| --- | --- |
| Tab / Shift+Tab | インデント / インデント解除（複数行選択にも対応） |
| Enter | 前の行のインデントを引き継ぐ。`{` `(` `[` `:` の後はさらに1段下げる |
| ⌘/Ctrl+Enter | 挿入 |
| Esc | 閉じる |

- 言語: 自動判定のほか、JavaScript / TypeScript / Python / Ruby / Go / Rust / Java / SQL / HTML / CSS / JSON / YAML / Bash / Dockerfile など
- テーマ: ライト / ダーク
- 見出し: 言語名、または任意のファイル名（例: `app.js`）を表示
- 「プレビュー」タブで、送信されるメールでの見た目を確認できる
- 言語・テーマ・タブ幅・見出しの有無は次回も引き継がれる

## 仕組み

- 受信者は拡張機能を入れていないので、色や背景はすべてインライン `style` でメールの HTML に埋め込みます（Gmail は送信時に `<style>` や `class` を削除するため）。
- メールソフトによって空白が潰れないよう、改行は `<br>`、インデントは `&nbsp;` にして挿入します。
- ブロックは1セルの `<table>` で作っているので、Outlook などでも背景や枠線が崩れにくいです。
- ハイライトには [highlight.js](https://highlightjs.org/) 11.11.1（BSD-3-Clause、`lib/` に同梱）を使っています。Manifest V3 では外部スクリプトを読み込めないため同梱しています。
- Gmail は Trusted Types を強制しているので、HTML の挿入は専用ポリシー（`gmail-code-block`）を通して行います。

## ファイル構成

```
gmail-code-block/
├── manifest.json
├── icons/                # 拡張機能のアイコン（icon.svg から PNG を生成）
├── src/content.js        # ボタン追加・エディタ・挿入処理
├── lib/highlight.min.js  # highlight.js（主要言語入り）
├── lib/dockerfile.min.js # Dockerfile 用の追加言語
├── test/mock-gmail.html  # 拡張機能なしで動作を見るためのモック
├── test/mock-received.html # 受信画面のモック（コピーボタン）
└── test/copy.test.mjs    # コピー・編集のテスト
```

アイコンを作り直すときは `icons/icon.svg` を編集して次を実行します（要 `rsvg-convert`）。

```bash
for s in 16 32 48 128; do rsvg-convert -w $s -h $s icons/icon.svg -o icons/icon-$s.png; done
```

`test/mock-gmail.html` は、フォルダをローカルサーバーで配信して開くと（例: `python3 -m http.server --directory gmail-code-block`）、拡張機能を入れずに動作を確認できます。

テストは `node --test test/copy.test.mjs` で流します（要 `playwright`）。

## 注意

- Gmail の DOM（`tr.btC` や `.bAK` など）が変わるとボタンが出なくなる可能性があります。その場合もショートカットは使えます。
- 拡張機能を入れていない受信者にはコピーボタンは出ません（メールでは JavaScript が動かないため）。その人が選択してコピーすると、インデントが `&nbsp;`（ノーブレークスペース）になることがあります。
- コピーボタンは、ブロックのインライン style（`white-space:pre-wrap` と `SFMono-Regular`）で見分けています。Gmail が style を書き換えるとボタンが出なくなる可能性があります。
