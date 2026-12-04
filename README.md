# AwardAR（賞状 AR プロトタイプ）

PathVoid（Niagara）の「渦を巻いて集まる／散る」粒子の動きを、three.js のシェーダーに移植した WebAR。
賞状のマーカーにカメラをかざすと粒が集まってトロフィーになり、タップで散る。PathVoid とは無関係の別プロジェクト。

## 動かし方（この PC）
```powershell
powershell -File serve.ps1
```
- デモ（カメラなし）: http://localhost:8080/?demo=1
- AR: http://localhost:8080/?ar=1&name=山田太郎 （要 `targets/marker.mind`。スマホのカメラは https か localhost のみ許可されるため、実機確認は https のホスティングが必要）

## 構成
- `index.html` … 画面と import map（three.js、MindAR を CDN から読む）
- `src/particles.js` … 粒子シェーダー（流れ場を 10 ステップたどる、PV_CubeToPath28 と同じ手法）と仮トロフィー形状
- `src/main.js` … デモ／AR の切り替え、タップ操作、受賞者名（`?name=`）
- `serve.ps1` … node 不要のローカルサーバー

## 仮マーカー
- `targets/marker_provisional.png`（白地に黒の図形。正方形）を紙に印刷して使う。`targets/marker.mind` は変換済み
- 本番の図柄に変えるときは、画像を `targets/` に置き、`serve.ps1` を起動して `http://localhost:8080/tools/compile.html?img=画像名.png&out=marker.mind` を開く（ネット接続が必要。完了すると `targets/` に保存される）

## まだのこと
1. **マーカー（本番）**: 賞状のロゴや幾何学模様で作り直す。紙印刷なので、つや消しの紙に濃く印刷し、実物で認識テストする
2. **トロフィー形状**: 今は仮の回転体。glb のメッシュ表面をサンプリングして `aTarget` に入れる形に差し替える
3. **長期運用**: three.js と MindAR は `vendor/` に同梱済み（CDN 依存なし）。静的ホスティング（GitHub Pages、Cloudflare Pages、自社サーバー）に置く。URL は賞状の QR に永続的に残るので、独自ドメインを推奨
4. **受賞者ごとの切り替え**: QR の URL に `?name=` を付ける。3D やマーカーを変えるなら `?id=` で設定 JSON を引く形に拡張
5. **実機テスト**: iPhone（Safari）、Android（Chrome）。LINE／Slack のアプリ内ブラウザではカメラが起動しないことがあるので、案内文を入れる

## 性能メモ
粒数は AR 時 25,000（デモ 40,000）。MindAR の認識と同時に動くので、スマホで重ければ `main.js` の `count` を下げる。
