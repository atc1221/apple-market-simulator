# Apple仕入れ・売却シミュレーター Ver.2.0

国内の新品未開封iPhone・iPad向けの仕入れ計算ツールです。Node.js 24とPython 3があれば、依存パッケージのインストールなしで起動できます。

```sh
npm test
npm start
```

ローカルでは http://localhost:3000/ を開きます。

## 操作

1. 仕入れ割引率、総予算、1台あたりの諸経費を設定します。初期値は30%、100万円、1,000円です。
2. ランキングを機種・容量・カラーで検索し、利益額またはROIで並べ替えます。価格リンクから公式掲載元と買取条件を確認できます。
3. 仕入れ最適化で台数配分を確認します。絞り込みが反映されます。「過去の確認価格も計算に含める」を解除すると、確認日が当日の正常な価格だけを使います。
4. 機種名を押すと、確認日ごとの最高価格または業者別の価格推移を表示します。
5. データ管理で手動価格更新またはCSV取込を行えます。端末固有の価格はブラウザに保存されます。端末間で移す場合やブラウザのデータを消す前は、CSVを出力してください。

原価は「公式価格 × (1 − 割引率)」を円単位で四捨五入し、諸経費を加算します。1台の損益分岐点は原価、見込利益は最高買取価格から原価を引いた額、ROIは見込利益を原価で割った割合です。最適化は在庫や店舗の台数上限を仮定せず、諸経費込みの予算内で整数台数の利益を最大化します。入力は0〜10億円で、厳密計算の状態数が上限を超えた場合は対象または予算の絞り込みを案内します。

## 初期データと価格確認

公開ページで確認できた価格を登録しています。初期収録は iPhone 17、iPhone 17e、iPhone Air、iPhone 18 Pro、iPhone 18 Pro Max、iPad (A16) 11インチの計84仕様です。過去シリーズや追加機種は、確認済みの価格と公式出典を用意して追加できます。モバイル一番と買取日本は手動登録に対応しています。

- [Apple公式 iPhone 17](https://www.apple.com/jp/shop/buy-iphone/iphone-17)
- [Apple公式 iPhone 17e](https://www.apple.com/jp/shop/buy-iphone/iphone-17e)
- [Apple公式 iPhone 18 Pro / Pro Max](https://www.apple.com/jp/shop/buy-iphone/iphone-18-pro)
- [買取ルデヤ iPhone 18 Pro](https://kaitori-rudeya.com/category/detail/254)
- [買取ルデヤ iPhone 18 Pro Max](https://kaitori-rudeya.com/category/detail/253)
- [Apple公式 iPhone Air](https://www.apple.com/jp/shop/buy-iphone/iphone-air)
- [Apple公式 iPad (A16)](https://www.apple.com/jp/shop/buy-ipad/ipad)
- [買取BASE 価格表](https://kaitori-base.com/?p=9907)
- [買取ルデヤ iPhone 17 ブラック](https://kaitori-rudeya.com/product/item/6268)
- [買取ルデヤ iPad価格表](https://kaitori-rudeya.com/category/detail/5)

価格が日本時間の当日より前、または最新のフィード取得が失敗した場合は「旧価格」と表示します。価格表に含まれる郵送加算、箱の状態、保証開始、台数制限などは元の条件を確認してください。買取BASEの公式案内ではLINEの価格が優先されます。

## GitHub Pages

1. このフォルダの内容をGitHubリポジトリのルートへ配置します。無料運用では公開リポジトリを使用し、秘密情報をコミットしないでください。
2. **Settings → Pages → Build and deployment → Source → GitHub Actions** を選択します。
3. **Actions → Price update and Pages → Run workflow** を既定ブランチで実行します。公開先は deploy ジョブの出力に表示されます。
4. 毎日09:07 JSTに価格更新を試行します。GitHub側の負荷で実行が遅れる場合があります。定期実行は既定ブランチが対象です。ブランチ保護でBotのpushが禁止される場合、運用ルールに沿って価格コミットの取り込み方法を設定してください。
5. iPhoneのSafariで公開URLを開き、共有メニューから「ホーム画面に追加」を選択します。初回オンライン起動でアプリと価格がキャッシュされ、次回から保存済みデータでオフライン利用できます。

## 自動価格更新

AppleのWebサイト利用規約は自動アクセスを制限しています。各社の公式ページを直接巡回する処理は搭載していません。各取得元から配信・利用の許可を得たHTTPSのJSONフィードを用意できた場合に使用します。フィード未設定時も手動データの公開と再読込ができます。[Apple Website Terms of Use](https://www.apple.com/legal/internet-services/terms/site.html)

GitHubの **Settings → Secrets and variables → Actions** に `PRICE_FEED_URLS` を追加し、取得元IDから許可済みフィードURLへのJSONマップを設定します。IDは `apple`、`base`、`rudeya`、`mobile`、`nihon` です。フィードの形式は `public/prices.json` と同じ `{"rows":[...]}` で、価格は整数円の文字列です。最低1件に当日JSTの確認日が必要です。リダイレクトや再試行は行わず、15秒のタイムアウトまたは5MBの応答上限を超えた場合も前回価格を保持します。取得後のJSONは既定ブランチに保存され、その実行でPagesに反映されます。

共有データを手動更新する場合は、CSVを用意し、次のコマンドで反映したJSONをレビューしてコミットします。

```sh
npm run update -- --import /path/to/prices.csv
npm test
```

CSVはUTF-8で、ヘッダーは `family,model,capacity,color,variant,source,condition,price,date,url` の順です。 `family` は `iPhone` または `iPad`、`variant` は回線や通信仕様、`condition` はApple公式価格が `official`、新品未開封買取が `sealed` です。確認日はJSTの `YYYY-MM-DD`、URLは取得元の公式HTTPS URLを指定します。機種・容量・色・仕様・取得元・確認日が一致する行は上書きされます。入力仕様は検証しますが、掲載内容との一致や実在性は確認担当者が出典で照合してください。
