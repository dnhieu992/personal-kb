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
