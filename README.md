# 明治期出版広告カタログデータベース WEB UI

国文研の公開済み、旧：明治期出版広告データベースを検索・閲覧するサイトです。
サーバー側のAPI、検索処理、書き込み可能なデータベースは使用しません。

<img width="756" alt="image" src="https://github.com/user-attachments/assets/d9959e5d-7b18-4ce0-bc5f-b7e2677a28ba" />

## サンプルサイト

下記のNetlifyの無料枠で公開中です。

https://symphonious-kashata-37d767.netlify.app/

## 必要な環境

- Node.js 22以上
- npm

## セットアップ

```sh
npm install
```

## 開発

```sh
npm run dev
```

表示される：

  ➜  Local:   http://localhost:5173/

のURL http://localhost:5173/ にアクセスしてください。

ブラウザ内のWorkerが`public/data/catalog.sqlite`を読み込むため、Viteの開発サーバー経由で確認してください。

## CSVの差し替え

入力CSVのヘッダーは`sample.csv`と同じ20列を、同じ順序で指定してください。既定値はリポジトリ直下の`sample.csv`です。

環境変数で指定する場合:

```sh
CATALOG_CSV=/path/to/meijiki.csv npm run build
```

データベース生成だけを別の入力で実行する場合:

```sh
npm run db:build -- --input /path/to/new-catalog.csv
```

公開済みデータを登録する場合は下記コマンドで出来ます。（数分かかります）

```bash
gzip -d meijiki.csv.gz
npm run db:build -- --input ./meijiki.csv
```

出力先を指定する場合は`--output`を追加できます。CSVの壊れた引用符、列数・ヘッダーの不一致、空ID、重複IDは行番号付きでエラーになり、既存のSQLiteファイルは置き換えられません。再掲された完全一致のヘッダー行だけは警告して読み飛ばします。

## 検証とビルド

```sh
npm run check
npm run test
npm run build
```

`npm run build`は次の順で実行します。

1. CSVから一時SQLiteファイルを生成する。
2. 通常テーブル、FTS5`trigram`インデックス、`integrity_check`、件数一致を検証する。
3. 検証済みのファイルを`public/data/catalog.sqlite`へ置き換える。
4. Viteで`dist/`を生成する。

`dist/`には`index.html`、JavaScript、CSS、SQLite WASM、SQLiteデータベースが含まれます。

## SFTPなどでWEBサイトに配置場合

`dist/`の中身をSFTPで任意のサブディレクトリへアップロードしてください。Viteの`base`は`./`で、ルーティングはハッシュ形式のため、サーバー側のURLリライトやAPI設定は必要ありません。静的サーバーが`.wasm`を配信できるようにしてください。

画面のURLは次の形式です。

- 検索: `#/search?q=検索語&page=1`
- 詳細: `#/records/個別広告ID?q=検索語&page=1`

詳細画面の戻るリンクには、検索語とページ番号が保持されます。

## データ出典

国文学研究資料館学術情報リポジトリ 明治期出版広告データベース： https://kokubunken.repo.nii.ac.jp/records/4731

サンプルの広告画像URLは、国文学研究資料館の「明治期出版広告データベース」のURLを使用しています。

<https://base1.nijl.ac.jp/~meiji_pa/padb/>

画像URLは入力CSVの`個別広告画像番号`列だけを出典として使用します。HTTPまたはHTTPSの`.jpg`だけを画像として描画し、その他の値は表示せず入力エラーとして扱います。HTTPSサイトでHTTP画像をHTTPSへ自動変換したり、プロキシしたりはしません。

## LICENSE

リポジトリ記載のアクセス権： Access Rights: open access が適用されます。

このソースコードはMITライセンスです。

