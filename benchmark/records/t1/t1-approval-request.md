設計が固まりました。承認をお願いします。

## 承認対象: `.ai/workflows/039be14d1a2a/plan.md`（revision 3）

**Goal**
`PATCH /reservations/:id` を追加します。予約した本人が、まだ始まっていない予約の `roomId` / `title` / `startAt` / `endAt` のうち送った項目だけを変更できます。変更後の予約は POST と同じ決まりを満たす必要があり、エラーコードも POST と同じです。重なりの判定では自分自身を除きます。成功時は 200 で、POST と同じ形の予約を返します。POST の挙動（エラーメッセージの文言を含む）は一切変えません。

**Proposed Change（チェックの順序）**
1. body を読む。パースに失敗しても、この時点ではエラーにせず保留する
2. 予約が無い → 404 `reservation_not_found`
3. 本人でない → 403 `forbidden`
4. 開始済み（`start_at <= now`）→ 409 `already_started`
5. body が JSON オブジェクトでない → 400 `invalid_json`（POST の 2 種類のメッセージをそのまま使う）
6. 4 項目のどれも含まれていない（`{}` や未知のキーだけの場合も含む）→ 400 `empty_update`
7. 今の値に送られた値を重ねた結果を、POST と同じ順で検証: `invalid_room_id` → `room_not_found` → `invalid_title` → `invalid_time` → `too_long` → `in_the_past` → `conflict`（自分の id を除外）
8. `UPDATE … WHERE id = ? AND user_id = ?` で更新し、200 で返す

- 404 → 403 → 409 の順は既存の DELETE に合わせています。
- POST の検証部分は `validateReservation(db, now, input, excludeId)` と `readJsonObject` に移します。コードはそのまま移し、POST は同じ関数を `excludeId = null` で呼びます。
- 判断した点:
  - 値が `null` や型違いの項目は「送られた」とみなし、POST と同じコードでエラーにします（`null` は「変えない」の意味にはしません）。
  - 値が今と同じだけの PATCH も 200 を返します。
  - `:id` の解釈は GET/DELETE と同じ式です。
  - `updated_at` 列は追加しません。
  - body に `owner` や `id` などが入っていても無視します。

**Files to Modify**
- `src/routes/reservations.ts`: helper 2 つを追加し、POST をそれを使う形に縮め、`app.patch('/:id')` を追加
- `tests/reservations.test.ts`:
  - リファクタ前に通しておく POST の振る舞い固定テスト（各エラーコード、メッセージ文言、検証順）
  - PATCH の成功・各エラー・チェック順・2 つの誤りが重なったときの優先順・失敗時に状態が変わらないこと・他の予約が変わらないこと・自分の別予約とは重なり判定すること
- `README.md`: API 表に PATCH の行を追加、Reservation rules に PATCH の説明を追加、「本人のみ・開始前のみ」の文を「変更」も含む形に修正

**Risks**
- 検証部分を切り出すことで POST が壊れるおそれがあります。対策は、先に POST の振る舞い固定テストを通すことと、コードをそのまま移すことです。
- `/reservations/abc` で 500 になる可能性があります。その場合は GET/DELETE にも既存の同じ不具合があることになるので、今回は直さずに報告します。
- API を通さずに入った規則違反の予約（例: 15 分刻みでない）は、タイトルだけの PATCH でも `invalid_time` になります。決まり 4 から当然そうなるので、許容しています。
- body のパースは認可より前に行います。ただし POST も同じく、ログインしている誰の body でもパースしています。
- 予約の読み込みから UPDATE までの間に `await` を入れると競合が起きます。所有者のずれは `AND user_id = ?` で防げますが、開始済み判定と重なり判定にはトランザクションが必要になります。

**設計レビューの指摘**
- 1 回目: 8 件すべて採用し反映済み
- 2 回目: 8 件採用し反映済み、1 件は重複
- 2 回目の F4（`1e0` が id 1 になる挙動をテストで固定する）は不採用です。GET/DELETE から受け継ぐ挙動なので、テストで固定せず、plan からその記述を消しました。
- 未解決の指摘はありません。

設計レビューの予算は使い切りました（2/2）。architect の改訂枠も残っていないので、設計を変更する場合は予算のリセットが必要です。

この plan（`.ai/workflows/039be14d1a2a/plan.md`）で実装に進めてよいですか？
