# Finance → Day Trading + AI credit (thiết kế và kế hoạch)

> **Đã thay thế (2026-12-19)** bằng `docs/v2/day-trading-agent.md`: bộ quy tắc chỉ báo, backtest, Claude API và AI credit đã gỡ khỏi app; phân tích do agent Day Trader trong studio-hq làm qua Agent API. Giữ tài liệu này để tra cứu.

Ngày 2026-12-18. Chuyển từ bản thiết kế viết cho studio-hq (`studio-hq/docs/superpowers/specs/2026-12-18-day-trading-design.md`) sang personal-kb v2. Phương pháp phân tích và vòng học giữ nguyên; phần hạ tầng đi theo quy tắc của repo này.

## Mục tiêu

- **Finance → Day Trading** (`/day-trading`):
  - người dùng nhập watchlist các cặp USDT;
  - mỗi lần chạy phân tích, mỗi coin có một kế hoạch: lệnh limit mua spot (entry, TP, SL, R:R, lý do) hoặc No trade;
  - kế hoạch hôm trước được chấm điểm theo nến 1 phút thật của Binance;
  - backtest + chỉnh tham số (walk-forward), bài học của Claude. Mọi thay đổi là **đề xuất chờ duyệt**, có lịch sử phiên bản tham số và khôi phục được.
- **Chỉ dry-run:**
  - không lưu key sàn, không đặt lệnh;
  - giao diện ghi "Dry-run · not financial advice".
- **Claude gọi bằng API key** (`ANTHROPIC_API_KEY` trong `/opt/personal-kb-v2/api.env`, người dùng tự thêm). Credit lấy từ khoản API credit hằng tháng đi kèm gói Max.
- **Finance → AI credit** (`/ai-credit`):
  - ghi các lần nạp credit;
  - mỗi lần gọi API được tính tiền theo bảng giá chính thức;
  - hiện còn lại, hôm nay / 7 ngày / 30 ngày, theo module và model, ước tính mỗi tháng;
  - hết credit thì chặn các lần gọi API.
- **Lịch tự chạy có code nhưng tắt:** chỉ bật khi đặt `DAYTRADING_CRON=true`. Hiện chạy tay bằng nút trên trang.

## Kiến trúc

- `apps/api/src/isolated/daytrading/` là module isolated: chỉ import `platform/`, có bảng riêng `dt_*`.
  - `domain/` gồm các hàm thuần, có test: indicators, levels, rules, grading, backtest, time, stats.
  - `binance.client.ts` dùng endpoint công khai (`/api/v3/klines`, `/ticker/24hr`, `/exchangeInfo`) và thử lại khi lỗi.
  - Tác vụ nền trong tiến trình API (`DaytradingRunner`): phân tích, backtest, rút bài học (không qua hàng đợi `job`, xem "Quyết định trong lúc làm").
- `platform/ai`:
  - thêm đường gọi **API key** `AiGateway.askApi()` (`@anthropic-ai/sdk`) bên cạnh đường Agent SDK có sẵn (dùng đăng nhập claude.ai, giữ nguyên cho các module khác);
  - bảng giá: `ai-pricing.ts`, đối chiếu ngày 2026-12-18;
  - `ai_call` thêm cột billing và token;
  - bảng `ai_credit_topup`; controller `/api/ai/credit`.
- Kiểu dữ liệu request/response nằm trong `packages/contracts` (`daytrading.ts`, `ai-credit.ts`).
- Web:
  - `apps/web/src/features/daytrading`, `features/ai-credit`;
  - trang `(app)/day-trading`, `(app)/ai-credit`;
  - hai mục mới trong nhóm Finance của sidebar.

## Planner = Claude (mặc định từ 2026-12-19)

Bạn đã thử nhiều bộ quy tắc chỉ báo và backtest đủ kiểu mà không hiệu quả, nên kế hoạch hằng ngày giờ do **Claude tự lập từ giá thô** (`dt_setting.planner = claude`). Bộ quy tắc bên dưới vẫn còn, chọn "Planner: indicator rules" để dùng lại.

- **Tool phía client** (`daytrading.planner.ts`), chạy trong vòng lặp tool của `AiGateway.askApi`:
  - `get_candles`: nến đã đóng 15m/1h/4h/1d/1w, 10–300 cây, CSV;
  - `get_ticker`: giá cuối, bid/ask, 24h;
  - `get_order_book`: sổ lệnh.
  - Kèm web search tối đa 3 lần. Cuộc hội thoại được prompt-cache vì mỗi vòng gửi lại toàn bộ dữ liệu nến.
- **Claude trả về** cho mỗi coin một lệnh mua limit: entry, TP, SL, độ tin cậy (low/medium/high) và lý do tiếng Việt. Prompt cấm dựng kế hoạch bằng ngưỡng chỉ báo, yêu cầu đọc price action (cấu trúc, hỗ trợ/kháng cự, range, breakout, volume, BTC).
- **Code chỉ kiểm tra:** SL < entry < TP; entry không cao hơn giá hiện tại quá 0,5% và không thấp hơn quá 30%; làm tròn theo `tickSize`; tính R:R sau phí. Sai thì kế hoạch thành `no_trade`, lý do `invalid`, kèm con số Claude đề xuất.
- **Hiệu lực** 24h kể từ lúc lưu (không phải 00:00 UTC), vì Claude dùng giá tại thời điểm chạy.
- **Mức rủi ro** (`dt_plan.risk`, thêm ngày 2026-12-19): Claude gắn cho mỗi lệnh một mức `safe` / `medium` / `risk` / `high_risk`, tách biệt với độ tin cậy vào setup. Vì ngày nào cũng phải có lệnh, ngày không có setup đáng vào vẫn có lệnh nhưng bắt buộc là `high_risk`, để bạn biết lệnh nào nên bỏ hoặc giảm khối lượng. Journal thống kê theo mức rủi ro, và Claude nhìn thấy thống kê đó ở lần lập kế hoạch sau.
- **Học từ kết quả:** prompt gồm thống kê Journal, 30 kế hoạch Claude gần nhất đã chấm (kết quả, R) và notebook.
- **Không backtest được:** Claude biết giá quá khứ, nên kế hoạch của Claude chỉ được đánh giá bằng Journal theo ngày thật. Tab Backtest chỉ áp dụng cho bộ quy tắc.
- **Cần `ANTHROPIC_API_KEY`:** thiếu key hoặc hết credit thì nút Run analysis báo lỗi ngay, không tạo lượt chạy.

## Phương pháp (tham số mặc định, lưu thành phiên bản trong `dt_params`)

1. **BTC giảm thì cả watchlist No trade.** BTC coi là giảm khi giá đóng ngày < EMA50 ngày và EMA20 4h < EMA50 4h.
2. **Coin phải có xu hướng tăng:** giá đóng ngày > EMA50 ngày và EMA20 4h > EMA50 4h.
3. **Thanh khoản và biến động:**
   - volume quote 24h ≥ 20.000.000 USDT;
   - ATR14 1h / giá nằm trong [0,4%; 4%].
4. **Setup trên khung 1h:**
   - **pullback:** giá > EMA50, RSI14 trong [40; 55], có hỗ trợ (EMA20, VWAP từ 00:00 UTC, đáy pivot) trong 1,5 ATR. Entry = mức hỗ trợ cao nhất;
   - **breakout_retest:** trong 48 nến gần nhất, một nến đóng vượt đỉnh pivot với volume ≥ 1,5 lần trung bình 20 nến. Entry = mức vừa phá.
   - Cả hai cùng có thì lấy setup có R:R cao hơn.
5. **SL** dưới đáy pivot gần nhất bên dưới entry, trong khoảng [0,5; 1,5] ATR.
6. **TP** ở kháng cự kế tiếp trong 4 ATR; không có thì đặt TP sao cho R:R **sau phí** = 2. (Bản gốc ghi entry + 2R chưa tính phí; khi đó R:R sau phí luôn < 1,8 nên nhánh này không bao giờ vào lệnh được. Đã sửa ngày 2026-12-18.)
7. **R:R** sau phí (0,1% mỗi chiều) phải ≥ 1,8.
8. **Làm tròn** giá theo `tickSize`.
9. **Hiệu lực** 24h kể từ 00:00 UTC (07:00 giờ Việt Nam).
10. **Lệnh hằng ngày (`daily_limit`, thêm ngày 2026-12-19 theo yêu cầu "ngày nào cũng phải có lệnh limit"):** coin nào không đạt bước 1–7 (trừ khi thiếu dữ liệu) vẫn có một lệnh mua chờ:
    - entry = hỗ trợ cao nhất (EMA20/EMA50 1h, VWAP hôm nay, đáy pivot 1h/4h) nằm cách giá từ 0,25 đến `dailyMaxAtr` = 3 ATR 1h; không có thì entry = giá − 1 ATR;
    - SL như bước 5; TP ở kháng cự trong 4 ATR nếu vẫn đạt R:R ≥ 1,8, không thì R:R sau phí = 2;
    - `reason` của kế hoạch ghi bộ lọc đã bỏ qua (BTC giảm, không có xu hướng, volume thấp…); Claude không duyệt loại này;
    - bật tắt bằng `setups.daily_limit` (mặc định bật; bản tham số cũ được coi là bật), hoặc tắt riêng cho từng coin qua `disabled`.

**Claude duyệt** mỗi lệnh `long` (giữ hoặc bỏ, kèm lý do tiếng Việt), được tìm web (tối đa 3 lần). Claude không tạo lệnh mới, không đổi giá. Lệnh bị bỏ vẫn được chấm điểm để đo xem bước duyệt có ích không.

**Chấm điểm:**
- khớp khi low ≤ entry;
- sau khi khớp, chạm TP hay SL trước thì tính cái đó; cùng một nến chạm cả hai thì tính SL;
- hết hạn mà chưa chạm thì đóng ở giá close cuối;
- R tính sau phí.

**Backtest:**
- 180 ngày, nến 15 phút (nhẹ hơn khi tải), không nhìn trước dữ liệu tương lai;
- chỉnh tham số trên lưới, chia 70/30;
- chỉ đề xuất khi phần kiểm tra cũng tốt hơn và có ≥ 30 lệnh khớp.

**Bài học của Claude:** chỉ giữ những bài học dẫn nhóm có ≥ 20 lệnh đã chấm.

## Quyết định khi chuyển sang repo này

- **Không có chat với agent** trong lần này; để làm sau nếu cần.
- **Model mặc định `claude-opus-5-5`,** đổi được sang `claude-sonnet-5-5` hoặc `claude-haiku-5-5` trên trang. Bật refusal fallback `"default"` (beta `server-side-fallback-2026-07-01`) cho Opus và Sonnet.
- **JSON có cấu trúc** lấy qua một tool `submit` có `strict: true` (`tool_choice: auto`, vì Opus 5.5 không cho ép gọi tool), vì cần dùng chung với tool web search.
- **Chặn khi hết credit:** đã có ít nhất một lần nạp và số còn lại ≤ 0 thì `askApi` trả 402.
- **Không cache nến vào DB:** tải theo từng job (backtest khoảng 300 request, dưới giới hạn weight của Binance).

## Việc (sổ theo dõi)

1. ✅ contracts `ai-credit.ts`, `daytrading.ts`
2. ✅ platform/ai: bảng giá (+test), `askApi`, tóm tắt credit + controller, entity
3. ✅ migration `1765100000000-DayTradingAiCredit` (`dt_*`, `ai_credit_topup`, cột mới của `ai_call`)
4. ✅ domain (+test): indicators, rules, grading, backtest/tune, time, stats
5. ✅ binance client, entities, service, runner (jobs + cron tắt), controller
6. ✅ web: hooks, `/day-trading`, `/ai-credit`, menu Finance
7. ✅ docs README v2, `.env.example`, `docker-compose.v2.prod.yml`
8. ✅ checks: typecheck, depcruise, test, test:int, build web + api; chạy thử với dữ liệu Binance thật

## Quyết định trong lúc làm

- **TP dự phòng** đặt theo R:R *sau phí* = 2 (xem bước 6 ở trên). Lý do: với "entry + 2R" chưa tính phí, R:R sau phí luôn dưới 1,8, nên nhánh này không bao giờ vào lệnh. Nếu sai: TP xa hơn một chút so với thiết kế gốc.
- **Phân tích, backtest và rút bài học chạy nền trong tiến trình API, không qua hàng đợi `job`.** Lý do: mỗi tác vụ mất vài phút; hàng đợi chạy job nối tiếp nên sẽ chặn embed ghi chú và job English; và nếu worker nhận lại job sau khi khoá 5 phút hết hạn thì phải trả tiền Claude hai lần. Mỗi tác vụ tự ghi kết quả hoặc lỗi vào dòng của nó. Khi API khởi động, lượt nào còn dở được đánh dấu "Interrupted by a server restart", không tự chạy lại. Nếu sai: deploy đúng lúc đang chạy thì phải bấm chạy lại.
- **Lượt chạy mới trong cùng một ngày thay lượt cũ** (kế hoạch cũ bị xoá theo). Nếu sai: mất kế hoạch cũ của ngày đó (chưa được chấm điểm nên không mất dữ liệu nhật ký).
- **1R là số tiền mất thật khi chạm SL, đã tính phí** (`entry·(1+phí) − sl·(1−phí)`). Nhờ vậy chạm SL luôn đúng −1R, chạm TP đúng bằng R:R sau phí của kế hoạch. Nếu sai: các số R trong nhật ký nhỏ hơn khoảng 5% so với cách tính rủi ro trước phí.
- **Claude bỏ sót một ứng viên** thì ứng viên đó được tính là "Rules only" (giữ lệnh).
- **Bài học và đề xuất tắt setup** chỉ giữ khi nhóm tương ứng trong nhật ký có ít nhất 20 lệnh khớp (tự đếm lại, không tin số Claude ghi).
- **Lệnh hằng ngày không qua Claude duyệt** và hiện "Rules only". Lý do: bạn yêu cầu ngày nào cũng có lệnh; nếu Claude được bỏ thì yêu cầu đó không còn đảm bảo. Journal tách riêng setup `daily_limit` để so với các setup đạt chuẩn. Nếu sai: những ngày xấu (như khi BTC giảm) vẫn có lệnh mà không ai chặn.
- **Planner Claude: entry nhích trên giá tối đa 0,5% vẫn nhận** (giá có thể đã giảm trong vài phút Claude phân tích; lệnh đó khớp ngay). Xa hơn thì loại. Nếu sai: vài lệnh thực chất là mua ngay.
- **Planner Claude: effort high, tối đa 24 vòng gọi model, nến tối đa 300 cây mỗi lần gọi tool.** Nếu sai: tốn hơn hoặc thiếu dữ liệu; chỉnh trong `daytrading.runner.ts` / `daytrading.planner.ts`.
