# Day Trading v3: agent phân tích và ghi, kb hiển thị và quản lý lệnh (thiết kế 2026-12-19)

> Thay cho `docs/v2/day-trading-agent.md` (v2: kb giữ watchlist, chấm điểm, bài học, nút "Ask agent").

## 1. Ý định

- **Một chiều:** agent (studio-hq) đọc và ghi vào kb; kb không bao giờ tác động ngược lại agent.
  - Phân tích, chấm điểm signal, viết bài học: do agent làm. Agent **không giữ dữ liệu** gì ngoài lịch sử chat (sửa 2026-12-19): watchlist, nhật ký signal và notebook nằm trên kb, agent đọc/ghi qua Agent API.
  - kb chỉ: hiển thị signal và lệnh, quản lý kết nối sàn, mở và đóng lệnh (bạn bấm, hoặc agent làm khi bạn bảo), giới hạn khối lượng lệnh.
- **Tạm thời agent chỉ tạo setup** (mỗi coin một lệnh mua giới hạn mỗi ngày, kèm mức rủi ro). Không tự đặt lệnh.
- **Phân tích như trader chuyên nghiệp:** lực nến, volume, xu hướng (có BTC), hỗ trợ/kháng cự mạnh. Chỉ dùng volume, RSI, mô hình nến. Không dùng chỉ báo khác.
- **Mỗi signal và lệnh có chart nến 30 phút** với khung lệnh long (vùng TP xanh, vùng SL đỏ) như TradingView, để phân tích lại sau này.
- **Khối lượng lệnh theo mức rủi ro**, có setup chung và setup riêng từng coin.

Không làm lúc này: agent tự đặt lệnh, HTTPS (bạn chấp nhận HTTP), short, dời SL, chốt từng phần.

## 2. Cách phân tích (cách B, bạn đồng ý)

Code tính chỉ số, Claude ra quyết định trong khuôn checklist. Mỗi signal lưu đúng những số liệu agent đã thấy.

**Code tính cho mỗi coin và BTC** (`studio-hq/src/server/invest/analysis/`, hàm thuần, có test):
- Cấu trúc xu hướng 1d / 4h / 1h từ đỉnh/đáy (pivot 3 nến hai bên): tăng (HH+HL), giảm (LH+LL), đi ngang.
- Vùng hỗ trợ/kháng cự trên 4h và 1h: gom các pivot gần nhau thành vùng; mỗi vùng có số lần chạm, volume tương đối khi chạm, lần chạm gần nhất.
- Volume: volume nến đóng gần nhất so với trung bình 20 nến (RVOL); áp lực mua/bán 20 nến (tổng volume nến xanh so với nến đỏ).
- Lực nến: tỉ lệ thân/biên độ, vị trí giá đóng trong nến, chuỗi nến mạnh.
- Mô hình nến: nhấn chìm tăng/giảm, búa / pin bar, sao băng, inside bar, sao mai, doji.
- RSI(14) kiểu Wilder và phân kỳ tăng/giảm trên hai đáy/đỉnh pivot gần nhất.

**Checklist cho lệnh long** (theo thứ tự các nguồn đồng ý: xu hướng → vùng → phản ứng → xác nhận → rủi ro):
1. Xu hướng: 4h không giảm, và BTC 4h không giảm.
2. Vùng: entry nằm trong một vùng hỗ trợ đã chạm ít nhất 2 lần.
3. Khoảng trống: TP không vượt kháng cự gần nhất; R:R sau phí ≥ 1,5.
4. Xác nhận: tại vùng có mô hình nến tăng hoặc nến mạnh, hoặc phân kỳ tăng RSI; RSI 1h không quá 75.
5. Volume: RVOL của nến phản ứng ≥ 1,2, hoặc volume bán giảm dần khi về vùng.

Đạt cả 5 → `safe`; trượt 1 → `medium`; trượt 2 → `risk`; còn lại → `high_risk`. Claude có thể đẩy mức rủi ro lên cao hơn (vì tin tức, sự kiện), không được hạ xuống thấp hơn mức code tính.
Ngưỡng (2 lần chạm, 1,2× volume, 75 RSI, R:R 1,5) là điểm khởi đầu từ tài liệu giáo dục, chưa có nghiên cứu kiểm chứng; chỉnh theo dữ liệu chấm điểm sau này.

## 3. Ai giữ gì

| Dữ liệu | Nơi giữ |
|---|---|
| Lịch sử chat với agent | studio-hq |
| Watchlist (`dt_watchlist`), notebook: ghi chú của bạn và bài học của agent (`dt_note`) | kb (tab Setup, tab Notebook) |
| Signal (agent đẩy lên, hoặc bạn tạo tay) kèm số liệu phân tích, chart 30m, kết quả signal (đây là nhật ký của agent), tổng quan thị trường | kb (`dt_signal`, `dt_run`) |
| Lệnh thật, kết nối sàn, setup khối lượng, token agent | kb (`dt_order`, `dt_size_setup`, env) |

Agent API của kb (`/api/agent/daytrading`, bearer token):
- `POST signals` (`write`): `{overview, model, signals: [{symbol, entry, take_profit, stop_loss, confidence, risk, rationale, analysis, chart}]}`. kb chỉ kiểm tra dạng dữ liệu (SL < entry < TP, số dương), không tự lấy giá. **Mỗi đồng một signal của agent mỗi ngày (giờ VN):** signal mới thay signal trước đó cùng ngày, trừ khi signal cũ đã có lệnh hoặc đã có kết quả; khi đó signal mới bị bỏ (trả về `kept: [symbol]`, kèm `replaced: n`).
- `PATCH signals/:id` (`write`): kết quả signal (outcome, filledAt, exitPrice, rMultiple) và nến 30m thêm tới lúc đóng; bị từ chối (409) khi signal còn hiệu lực.
- `GET signals?state=all|to_grade|graded` (`read`): kèm `analysis`, không kèm chart; `to_grade` = hết hạn, chưa có kết quả, cũ trước.
- `GET watchlist`, `GET notes`, `GET orders`, `GET setup` (`read`).
- `POST notes` (`write`): bài học của agent `{text, evidence}`, nguồn `lesson`.
- `POST orders` `{signalId, sizeUsdt?}` và `POST orders/:id/close` (`trade`): chỉ khi bạn yêu cầu agent.

kb bỏ: `dt_request` và nút "Ask agent", `GET context`, duyệt bài học, Journal, bộ chấm điểm hằng giờ. Bảng cũ giữ lại, không xoá dữ liệu (`dt_note` chép bản notebook mới nhất từ `dt_memory`).

## 4. Lệnh thật (kb)

- **Sàn:** BingX spot hoặc Binance spot, một sàn, chọn theo key có trong `/opt/personal-kb-v2/api.env` (đặt cả hai thì API không khởi động):
  - BingX: `BINGX_API_KEY`, `BINGX_API_SECRET`, tuỳ chọn `BINGX_TRADE_URL=https://open-api-vst.bingx.com` (giao dịch giả lập). OCO: lệnh limit chốt lời + lệnh trigger-limit cắt lỗ. ID lệnh giữ dạng chuỗi (lớn hơn 2^53), client order id = UUID bỏ dấu `-`.
  - Binance: `BINANCE_API_KEY`, `BINANCE_API_SECRET`, tuỳ chọn `BINANCE_TRADE_URL` (testnet `https://testnet.binance.vision`).
  - Chart vẫn lấy nến 30m công khai của Binance. Không nhập key qua form (đang chạy HTTP).
- **Đặt lệnh từ signal:** khối lượng = setup của coin (hoặc setup chung) theo mức rủi ro của signal; bạn có thể nhập ít hơn, không nhiều hơn. Mức 0 = không cho đặt. Tổng tiền các lệnh đang chờ/đang mở không vượt mức tối đa chung.
  - Gửi lệnh LIMIT BUY GTC, làm tròn giá theo tick size, khối lượng theo step size, kiểm tra min notional.
- **Đồng bộ mỗi phút:**
  - Chờ khớp → khớp đủ: đặt OCO bán (TP = LIMIT_MAKER, SL = STOP_LOSS_LIMIT) cho khối lượng thực nhận (trừ phí nếu phí tính bằng coin) → `open`.
  - Chờ khớp quá hạn signal → huỷ (phần đã khớp thì đặt OCO cho phần đó) → `closed` / `open`.
  - Đang mở → OCO xong: `closed` với lý do `tp` / `sl`, giá thoát, lãi/lỗ USDT sau phí.
- **Đóng tay:** chờ khớp → huỷ; đang mở → huỷ OCO rồi bán market → `closed` lý do `manual`.
- **Lệnh đóng:** kb nối thêm nến 30m vào chart tới lúc đóng.

## 5. Setup khối lượng (tab Setup của kb)

- Setup chung: USDT tối đa mỗi lệnh cho `safe` / `medium` / `risk` / `high_risk`, và tổng tối đa các lệnh đang mở.
- Setup riêng từng coin: cả một hàng 4 mức. Có hàng riêng thì dùng hàng riêng, không có thì dùng setup chung.
- Áp cho mọi lệnh: bạn bấm, agent đặt, hay setup tạo tay.
- Tab Setup có thêm: trạng thái kết nối sàn và số dư USDT, token agent.

## 6. Giao diện kb

- **Signals:** signal của agent và setup tạo tay (nhãn Manual), có phân trang. Mỗi dòng: nút chart (dialog chart 30m + khung lệnh long), nút ghi chú, nút Đặt lệnh (dialog chọn khối lượng). Nút "Tạo setup" mở form tạo tay (kb tự lấy nến 30m công khai cho chart).
- **Order history:** lọc All / Open / Closed, phân trang, mỗi lệnh có chart và nút Đóng lệnh khi còn mở.
- **Notebook:** ghi chú của bạn (thêm/sửa/xoá) và bài học của agent (nhãn Agent lesson, kèm bằng chứng).
- **Setup:** như §5, thêm Watchlist (thêm coin, tắt/bật, xoá).
- Chart vẽ bằng SVG tự viết (nến, volume, vùng TP/SL từ lúc tạo tới hết hạn hoặc lúc đóng), không thêm thư viện.

## 7. studio-hq

- Không có bảng riêng: watchlist, nhật ký và notebook đọc từ kb mỗi lần chạy.
- Lượt phân tích (07:00 hằng ngày, hoặc giao qua chat): tính số liệu → Claude (tool `analyze_coin`, nến, sổ lệnh, tìm web) → kiểm tra theo checklist → `POST signals` lên kb kèm nến 30m (96 nến) và số liệu phân tích (có danh sách điểm checklist bị trượt).
- Chấm điểm mỗi giờ trong worker: `GET signals?state=to_grade` → nến 1m → kết quả → `PATCH` kb kèm nến 30m tới lúc đóng. Lỗi thì lần sau tự chấm lại (signal vẫn ở `to_grade`).
- Bài học Chủ nhật: `POST notes` lên kb (bạn sửa được ở tab Notebook).
- Chat với Day Trader có tool đặt/đóng lệnh qua kb, chỉ dùng khi bạn yêu cầu; kb vẫn chặn theo setup khối lượng.
- Bỏ: vòng hỏi kb mỗi 5 phút.

## 8. Rủi ro đã biết

- HTTP: token agent (kể cả quyền `trade`) đi qua mạng không mã hoá. Bạn chấp nhận tạm thời.
- Tool đặt lệnh trong chat có thể bị nội dung web chèn lệnh: chỉ có trong chat (không có trong lượt phân tích), kb chặn theo khối lượng, và token phải có quyền `trade` mới đặt được.
- Ngưỡng checklist chưa được kiểm chứng.

## 9. Swing Trader (2026-12-22): thay cách tìm setup, giữ nguyên kiến trúc

Agent bỏ day trading (mỗi coin một lệnh mỗi ngày, hiệu lực 24 giờ, checklist 5 điểm ở §2) vì 12 setup đầu được chấm cho
−5,35R: stop chỉ cách entry 0,4–1,1% trong khi biên độ ngày là 4–6%, và bị ép ra lệnh cả khi thị trường giảm. Thay bằng
luật swing cố định, đã backtest (thiết kế và số liệu: `studio-hq/docs/superpowers/specs/2026-12-22-swing-trader-design.md`).
§1, §3–§8 không đổi: agent vẫn một chiều, không giữ dữ liệu, không tự đặt hay đóng lệnh.

- **Luật (code của agent tính trên nến ngày, UTC):** BTC đóng cửa trên trung bình 50 ngày (cổng; dưới thì không mua mới) →
  coin đóng cửa trên đỉnh 20 ngày trước → lệnh mua limit tại giá đóng cửa, chờ khớp tối đa 3 ngày → SL = 3 × ATR ngày dưới
  entry, TP = 3R → thoát sớm khi một nến ngày đóng cửa dưới đáy 10 ngày trước. Tối đa 5 setup chạy cùng lúc.
- **Claude chỉ đánh giá ứng viên**, không tự nghĩ giá: `take` → signal mức `medium`, `caution` → `risk`, `skip` →
  `high_risk` (khối lượng mặc định 0). Mọi ứng viên đều được ghi để nhật ký cho thấy việc đánh giá có ích hay không.
- **Ngày không có gì để mua** (cổng đóng, không có breakout, hết chỗ): agent vẫn gửi một lượt chạy chỉ có tổng quan.
  Vì vậy `POST /agent/daytrading/signals` nhận `signals: []` (trước đây cần ít nhất 1).
- **Signal swing** có `analysis.system = "swing-v1"`, `analysis.rules` (luật lúc tạo), `validHours` ≤ 72 (cửa sổ khớp lệnh).
  Sau khi hết cửa sổ đó, signal nằm ở `to_grade` cho tới khi vị thế kết thúc (SL, TP, hoặc luật thoát = `expired`); agent
  chấm trên nến 1 giờ mỗi giờ.
- **Lệnh thật:** OCO của kb vẫn lo TP và SL. Luật thoát theo đáy 10 ngày thì kb không tự làm: tổng quan buổi sáng liệt kê
  "CẦN ĐÓNG TAY" những lệnh còn mở mà luật đã thoát; bạn đóng trên trang, hoặc bảo agent đóng trong chat.
- **Khối lượng:** phần giải thích của mỗi signal ghi khối lượng gợi ý theo % vốn (chạm SL lỗ khoảng 1% vốn). Setup khối
  lượng theo mức rủi ro ở §5 vẫn chỉ là giá trị điền sẵn.

### 9.1 Tab Signals đọc theo luật swing

Trang không tính gì: mọi con số đến từ agent, kb chỉ lưu và hiển thị.

- **Khung "Today"** (đầu tab Signals) dựng từ `dt_run.scan` (migration `1766500000000-DtRunScan`), là thứ agent gửi kèm
  lượt chạy trong `POST /agent/daytrading/signals` (`scan`, tuỳ chọn, kiểu `DtRunScan`): cổng BTC (giá đóng cửa, trung bình,
  khoảng cách %), các breakout của ngày (`sent` / `no_slot` / `running`), số setup đang chạy trên tối đa, mọi coin đã quét
  kèm khoảng cách tới breakout, và các lệnh thật cần đóng tay. Tiêu đề là một trong bốn trạng thái (`swingDay`): đứng ngoài
  (cổng đóng), không có setup, hết chỗ, có N setup. Dưới đó là dải "How it trades" (luật lấy từ `scan.rules`, không viết
  cứng trên web) và ghi chú của agent. Lượt chạy không có `scan` (bản agent cũ) chỉ hiện ghi chú.
- **Mỗi dòng signal** có `swing` (đọc từ `analysis` bằng `swingOf`; `null` với setup tay hoặc kiểu day trade cũ). Cột
  Review hiện đánh giá của Claude (Take / Caution / Skip) thay cho mức rủi ro; Stop và Target kèm % so với giá mua; Size là
  khối lượng gợi ý theo % vốn; "On paper" là trạng thái trên giấy (`signalStage`): Waiting to fill → Holding → Target hit /
  Stopped out / Rule exit (`expired` của setup swing = thoát theo đáy N ngày) / Not filled.
- **"Holding"** cần agent báo đã khớp: `PATCH /agent/daytrading/signals/:id/fill {filledAt}` (lần báo đầu được giữ; signal
  đã có kết quả thì từ chối). Kết quả của setup **đã khớp** được nhận cả khi `validTo` chưa qua (chạm SL / TP sớm trong cửa
  sổ khớp); `not_filled` vẫn chỉ nhận sau `validTo`. Signal đã có kết quả thì không đặt lệnh thật được nữa.
- **Hộp chi tiết** (nút biểu đồ của dòng): vì sao luật chọn (cổng, breakout, khối lượng), kế hoạch từng bước với số của
  chính setup đó (mua, stop = N × ATR ngày, target, thoát sớm), ghi chú của agent, rồi biểu đồ 30m. Với setup đang giữ, dòng
  "Early exit" hiện mức đáy N ngày hôm nay, tính từ `dt_price_day` (`trailLevel`; chỉ hiện khi đủ N ngày liền nhau).

## 10. Bụi không tính vào lãi lỗ (2026-12-22)

Phí mua thường bị trừ bằng chính coin, nên số coin còn lại không tròn bước lot của sàn: lệnh bán chỉ đặt được phần tròn
xuống (`sellQty`), phần lẻ ("bụi", `dt_order.dustQty`, migration `1766600000000-DtOrderDust`) nằm lại trong ví. Trước đây
lãi lỗ tính toàn bộ tiền mua trên phần bán được, nên bụi bị coi là lỗ: với lệnh 30 USDT mua BNB (bước 0,001 BNB ≈ 1,5%
lệnh), giá tăng mà P&L vẫn âm 0,45 USDT.

- `dustQty` = coin khớp − phí bằng coin − `sellQty`, chỉ khi nhỏ hơn một bước lot (`dustQty()` trong `domain/orders.ts`);
  chênh từ một bước trở lên là coin đã rời ví, không phải bụi.
- Giá vốn tính vào lãi lỗ = tiền mua × `sellQty` / (`sellQty` + `dustQty`) (`tradedCost()`): phí bằng coin vẫn là chi phí,
  bụi thì không. Dùng chung cho lãi lỗ đã đóng (`addSale`) và `costLeftUsdt` của lệnh đang giữ, nên P&L tạm tính và P&L khi
  đóng khớp nhau.
- Lệnh cũ có `dustQty` null: lệnh đã đóng giữ nguyên lãi lỗ; lệnh đang mở được lần đồng bộ kế tiếp điền lại (đọc phí của
  lệnh mua trên sàn).

## 11. Xếp hạng sao cho coin (2026-12-22)

Tab Setup có hàng sao ngay dưới tên coin: mỗi coin trong watchlist được bạn chấm 1–5 sao (`dt_watchlist.rating`, 0 = chưa chấm,
migration `1766700000000-DtWatchlistRating`). Bấm sao thứ n để chấm n sao, bấm lại đúng sao đang sáng cuối cùng để xoá.
Danh sách mở ra mặc định xếp từ nhiều sao xuống ít sao (cùng số sao thì A→Z); bấm tiêu đề cột để xếp theo cột khác, bấm **Stars** cạnh Symbol để xếp lại theo sao.
`PATCH /daytrading/watchlist/:symbol` nhận `enabled`, `rating` hoặc cả hai (`DtWatchSet`); bật/tắt phân tích không đổi
số sao. Sao là đánh giá của bạn: agent đọc được qua watchlist (`rating`) nhưng luật swing chưa dùng tới.

Phía trên bảng có ô lọc theo tên coin (`CoinFilter.tsx`, 2026-12-25): gõ là bảng lọc ngay theo các coin có chứa chữ đó, kèm
gợi ý; chọn một gợi ý thì chỉ còn đúng coin đó. Lọc trên trình duyệt, không gọi API.

## 12. Chart của từng coin (2026-12-22)

Nút biểu tượng nến cạnh tên coin ở tab Setup mở chart 90 cây nến gần nhất với khung D1 (mặc định), H4, H1, M30, M15; cây
cuối là cây đang chạy, làm mới mỗi 10 giây mà không làm mất vị trí đang kéo/zoom. Dữ liệu: `GET /daytrading/candles?symbol&interval`
(`DtCandleQuery`), đọc thẳng nến công khai của Binance, không lưu DB; cặp Binance không có → 404, Binance không trả lời → 503.
Phần vẽ dùng chung với chart của tín hiệu nằm ở `candle-chart.tsx`.

**Giao diện (2026-12-27):** chart luôn ở nền sáng, kể cả khi trang đang dark mode (khung chart mang `data-theme="light"`), nến
trắng/đen (tăng rỗng, giảm đặc; chủ trang chọn), volume xanh/đỏ theo màu Binance. Trên điện thoại bố cục theo app Binance: giá lớn ở trên, khung giờ là chữ phẳng, chart sát hai
mép, nút chỉ báo nằm dưới chart; mở ra khoảng 40 nến (mỗi nến 8px), ghi giá cao nhất/thấp nhất đang thấy, bớt chữ trên nến.
Chart chỉ hiện lệnh đang open (mũi tên mua, đường giá mua và TP), không hiện lệnh đã đóng.
Số nến mở ra, lệnh nào hiện và chữ trên nến: `chart/chart-view.ts` (có test).

## 13. Tab Analyze (2026-12-27)

Trang chỉ còn ba tab: Order history, **Analyze**, Setup. Bốn tab Journal, My style, Signals, Claude đã bỏ khỏi trang; bảng dữ
liệu và API của chúng giữ nguyên vì agent vẫn dùng.

- Nút **Analyze** mở hộp toàn màn hình để tự viết phân tích, kèm tối đa 20 ảnh (chọn, dán hoặc kéo thả). Đóng khi chưa lưu
  thì hỏi lại. Danh sách là từng dòng (giờ, câu đầu, số ảnh), bấm để mở / đóng; sửa và xoá trong dòng đang mở.
- Bảng `dt_analysis` (migration `1767300000000-DtAnalysis`); API `GET / POST /daytrading/analyses`, `PUT / DELETE …/:id`. Ảnh là
  địa chỉ `/api/uploads/images/…`, địa chỉ khác bị từ chối. Agent chưa đọc các phân tích này.
- Chuyển từ tab cũ sang Setup: nút dừng Claude trên mọi coin (hiện khi có coin đang bật) và mọi lệnh mua đang chờ, kể cả
  lệnh đặt từ signal.
