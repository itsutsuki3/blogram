# Bloglam | 大学生活のすゝめ

Cloudflare Pages（blogram.pages.dev）から移行した静的サイトです。Cloudflare Workers の Static Assets として公開します。

- Workers: https://blogram.itsutsuki33.workers.dev/
- サブドメイン配下: https://sub.itsuki-campuslife.com/blogram/

## Cloudflare Workers で公開する

GitHub リポジトリを Cloudflare の Workers & Pages から接続し、Worker 名は `blogram`、Production branch は `main`、Deploy command は `npx wrangler deploy` を使います。`main` への push で自動デプロイされます。

`/api/posts` は worker.js がブログの RSS（https://itsuki-campuslife.com/feed/）を取得して JSON で返します。
