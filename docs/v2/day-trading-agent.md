# Day Trading agent: studio-hq phân tích, personal-kb quản lý (kế hoạch 2026-12-19)

> **Đã thay thế (2026-12-19)** bằng `docs/v2/day-trading-v3.md`: kb không còn gọi ngược agent (bỏ context, request, lesson), agent tự giữ dữ liệu phân tích, kb đặt lệnh thật và giới hạn khối lượng theo rủi ro. Giữ tài liệu này để tra cứu.

> Thay cho `docs/v2/day-trading.md` (bộ quy tắc chỉ báo, Claude API trong kb) và
> `studio-hq/docs/superpowers/specs/2026-12-18-day-trading-design.md` (agent tự giữ dữ liệu trong `invest.db`).
> Hai tài liệu đó giữ lại để tra cứu, không làm tiếp.

## 1. Ý định

- Bộ quy tắc chỉ báo đã thử nhiều lần, backtest đủ kiểu, không hiệu quả. Bạn muốn **Claude tự đọc giá và dùng kiến thức của nó** để tìm setup.
- **Ngày nào cũng phải có lệnh cho mỗi coin**, kèm **mức rủi ro** (`safe` / `medium` / `risk` / `high_risk`) để bạn tự quyết bỏ hay giảm khối lượng.
- Về sau agent **đặt lệnh thật** khi bạn tích hợp key sàn.
- **Một bộ não, một nơi quản lý:**
  - **Bộ não:** agent "Day Trader" trong studio-hq. Chạy bằng đăng nhập Claude Code (gói Max), nên không tốn tiền API. Dùng lại hạ tầng có sẵn: nhân viên, lịch chạy, chat, guard, trần 80% hạn mức tuần.
  - **Nơi quản lý:** personal-kb là nơi duy nhất giữ watchlist, cài đặt, giới hạn rủi ro, kế hoạch, lệnh, chấm điểm, nhật ký, notebook, và (về sau) key sàn. Agent chỉ thao tác qua **Agent API** của kb.

Vì sao bản trước "chưa như ý": logic bị chia ba nơi. kb tự gọi Claude API (tốn tiền, chưa có key), có thêm bộ quy tắc chỉ báo không ai tin, và tôi phải import tay. Bản này gom lại thành một đường duy nhất.

## 2. Quyết định đã chốt

| # | Quyết định | Ai chốt |
|---|---|---|
| 1 | **kb giữ key sàn và tự gửi lệnh lên Binance.** Agent gọi kb "đặt lệnh cho plan X". kb kiểm tra giới hạn rủi ro rồi mới gửi. Agent không bao giờ thấy key. | Bạn |
| 2 | **Gỡ khỏi kb:** nút Run analysis gọi Claude API, bộ quy tắc chỉ báo, backtest, tune tham số, chọn model/planner, trang AI credit. kb không gọi Claude nữa. | Bạn |
| 3 | Mỗi ngày mỗi coin một lệnh mua limit (entry, TP, SL, R:R sau phí), kèm `risk` và `confidence`. Ngày không có setup thật vẫn có lệnh, gắn `high_risk`. | Bạn (các buổi trước) |
| 4 | Chạy thử (dry run) trước. Lệnh thật chỉ bật khi đủ điều kiện ở §7. | Tôi đề xuất |
| 5 | kb không gọi được vào Mac, nên **agent hỏi kb định kỳ** (5 phút, chỉ là HTTP, không tốn token) để nhận yêu cầu "phân tích ngay" từ trang kb. | Tôi quyết |
| 6 | Bảng của các phần bị gỡ **giữ lại trong DB** (không xoá dữ liệu). Chỉ gỡ code và giao diện. Muốn xoá bảng thì làm migration riêng sau. | Tôi quyết |

## 3. Kiến trúc

```
Mac của bạn                                          VPS
┌─────────────────────────────────┐   HTTPS + token   ┌──────────────────────────────────────┐
│ studio-hq                        │ ────────────────▶ │ personal-kb                          │
│  nhân viên "Day Trader"          │   Agent API       │  /api/agent/daytrading/*             │
│   • lịch 07:05 (giờ VN)          │                   │  watchlist · cài đặt · giới hạn rủi ro│
│   • chat: "phân tích lại ETH"    │ ◀──────────────── │  plans · orders · chấm điểm · journal │
│   • hỏi kb 5 phút/lần            │   yêu cầu chờ     │  notebook · nhật ký gọi API           │
│  tool: giá Binance (công khai),  │                   │  (giai đoạn 3) key sàn → Binance     │
│        kb_* (Agent API), web     │                   │  trang Day Trading cho bạn xem/duyệt │
└─────────────────────────────────┘                   └──────────────────────────────────────┘
```

- Chấm điểm là code thuần trong kb, chạy theo lịch riêng mỗi giờ. Hiện giờ chỉ chấm khi có lượt phân tích, nên cần sửa.
- Mac tắt thì agent không chạy. Trang kb hiện "agent lần cuối liên lạc lúc …", để bạn biết.

## 4. Agent API (personal-kb)

**Xác thực:**
- Token cho agent, tạo ở trang Cài đặt Day Trading, chỉ hiện đúng một lần lúc tạo, lưu dạng hash sha256. Có thể thu hồi.
- Mỗi token có quyền riêng: `daytrading:read`, `daytrading:write`, và `daytrading:trade` (giai đoạn 3).
- Gửi qua header `Authorization: Bearer …`. Route agent tách khỏi phiên đăng nhập web.
- Mỗi lần gọi ghi vào bảng `agent_call` (token, route, kết quả, thời điểm), xem được trên trang.

| Route | Quyền | Việc |
|---|---|---|
| `GET /agent/daytrading/context` | read | Toàn bộ những gì agent cần trong một lần gọi: watchlist, phí, giới hạn rủi ro, chế độ dry/live, plan và lệnh đang mở, thống kê journal (cả theo `risk`), 30 plan gần nhất đã chấm, notebook, yêu cầu đang chờ. Cập nhật "agent last seen". |
| `POST /agent/daytrading/plans` | write | Nộp kế hoạch: tổng quan và mỗi coin một plan (entry, TP, SL, confidence, risk, rationale). Kiểm tra như `checkPlans` hiện có, thay lượt chạy cùng ngày. Thay cho `POST /daytrading/runs/import`. |
| `POST /agent/daytrading/requests/:id/claim`, `…/done` | write | Nhận và đóng yêu cầu "phân tích ngay" bạn bấm trên kb. |
| `POST /agent/daytrading/notebook-proposals` | write | Đề xuất bài học. Bạn duyệt trên kb mới ghi vào notebook. |
| `POST /agent/daytrading/orders` (giai đoạn 3) | trade | "Đặt lệnh cho plan X". kb kiểm tra giới hạn ở §7, rồi gửi LIMIT mua lên Binance; khớp thì đặt OCO cho TP/SL. |
| `POST /agent/daytrading/orders/:id/cancel`, `GET …/orders` (giai đoạn 3) | trade / read | Huỷ lệnh, xem trạng thái lệnh. |

Kiểu dữ liệu vào và ra nằm trong `packages/contracts` (zod) như mọi API khác.

## 5. Thay đổi trong personal-kb

**Gỡ:**
- `AiGateway.askApi` và vòng lặp tool, đường Claude planner và review trong runner, `domain/rules|backtest|indicators` và test của chúng.
- Đề xuất tham số và tắt setup, tab Backtest, bộ chọn planner và model, trang `/ai-credit` cùng mục menu, biến `ANTHROPIC_API_KEY` và `DAYTRADING_CRON`.

**Giữ:**
- watchlist, plans, `checkPlans`, chấm điểm, journal, notebook, mức rủi ro.
- Dữ liệu cũ (plan do bộ quy tắc tạo vẫn nằm trong journal với nhãn setup của nó).

**Thêm:**
- Bảng `agent_token`, `agent_call`, `dt_request`, `dt_setting` (chế độ, giới hạn rủi ro, agent last seen).
- Lịch chấm điểm mỗi giờ.

**Trang Day Trading:**
- **Today:** kế hoạch, cột Risk, nút "Nhờ agent phân tích", trạng thái agent.
- **Watchlist**, **Journal** (theo coin, setup, risk, độ tin cậy), **Notebook** (cả đề xuất chờ duyệt).
- **Cài đặt:** token agent, chế độ, giới hạn rủi ro, nhật ký gọi API.
- **Orders** (giai đoạn 3).

## 6. Agent "Day Trader" trong studio-hq

- **Nhân viên mới** `trader` với loại việc `invest_analyze` (giai đoạn 2), sau đó thêm `invest_lessons` (bài học hằng tuần).
  - Giao được qua chat: "phân tích hôm nay", "xem lại LINK".
  - Mục "My Invest → Day Trader" ở menu trái là trang nhân viên `/staff/trader` (chat, cài đặt, lịch).
  - Việc invest vẫn hiện trên board Tasks (để thấy lỗi), nhưng không làm báo cáo sáng của Producer chạy lại.
- **Tool** (MCP trong tiến trình, tên `invest`):
  - Đọc giá Binance công khai: `get_candles`, `get_ticker`, `get_order_book`, chuyển từ `daytrading.planner.ts`.
  - Đọc kb (chỉ đọc): `kb_context`, dùng khi chat.
  - **Ghi vào kb do handler làm, không phải agent** (khác bản nháp ban đầu): handler đọc context, đưa vào prompt; agent trả kết quả có cấu trúc (zod); handler nộp `POST plans` / `POST lessons` và đóng yêu cầu. Nhờ vậy không nộp trùng, lỗi được đóng đúng yêu cầu, và test được bằng runner giả. Giai đoạn 3 cũng đặt lệnh theo cách này.
  - Cộng WebSearch, tối đa vài lần mỗi lượt.
  - Agent không có Bash và không ghi file: mọi thay đổi đều đi qua kb. Guard có test cho điều này.
- **Prompt:** chuyển `PLANNER_SYSTEM` hiện có: đọc price action và BTC, không dựng kế hoạch bằng ngưỡng chỉ báo, mỗi coin một lệnh, định nghĩa 4 mức rủi ro, lệnh bắt buộc thì là `high_risk`. Prompt nhận thêm thống kê journal và notebook từ `kb_context`.
- **Lịch chạy:**
  - 07:00 giờ máy mỗi ngày (giờ chỉnh được ở trang nhân viên), chạy cả khi hàng đợi đang có việc game; có trần hạn mức tuần.
  - Hỏi kb mỗi 5 phút xem có yêu cầu chờ không. Có thì xếp việc `invest_analyze`.
  - Chủ nhật: `invest_lessons`.
- **Cấu hình:** `KB_URL`, `KB_AGENT_TOKEN` trong `.env.local` của studio-hq (không commit). Worker tự đọc `.env.local`. Thiếu cấu hình thì lịch không chạy, việc giao tay báo lỗi rõ.
- **Code:** `src/server/invest/` (kb-client, market, prompts, tools, requests), `src/server/worker/handlers/invest.ts`, test ở `tests/server/invest.test.ts`.
- **Chi phí:** chạy trên gói Max, tính vào hạn mức tuần như các nhân viên khác; có trần mỗi việc (`config.budgetFor`).

## 7. An toàn

- **HTTPS:**
  - Hiện kb chạy HTTP thuần qua IP. Giai đoạn 1–2 tạm chấp nhận được, vì token chỉ có quyền đọc và nộp kế hoạch chạy thử.
  - **Giai đoạn 3 không bắt đầu khi chưa có HTTPS:** cần một domain trỏ về VPS, có Caddy hoặc Let's Encrypt.
- **Key sàn:**
  - Chỉ bật quyền giao dịch spot, **tắt quyền rút tiền**, giới hạn IP chỉ cho IP của VPS.
  - Key nằm trong `api.env` trên VPS, không lưu trong DB. Bạn tự thêm.
- **Giới hạn trong kb trước khi gửi bất kỳ lệnh nào** (mặc định chặt, chỉnh ở trang Cài đặt):
  - chế độ `dry` / `live`, mặc định `dry`;
  - chỉ coin trong watchlist; chỉ lệnh từ plan còn hiệu lực hôm nay;
  - khối lượng tối đa mỗi lệnh (USDT); số lệnh mở tối đa;
  - **lỗ tối đa mỗi ngày:** chạm ngưỡng thì tự chuyển về `dry` và huỷ lệnh chờ;
  - mức rủi ro tối đa được tự đặt, mặc định không tự đặt `high_risk`;
  - **duyệt tay từng lệnh:** mặc định bật lúc đầu. Agent đặt thì lệnh vào trạng thái "chờ bạn duyệt" trên kb.
  - nút **dừng khẩn cấp** trên trang.
- **Ghi lại mọi lần gọi API** của agent. Đặt hay huỷ lệnh đều ghi lý do và ai yêu cầu.

## 8. Giai đoạn và việc cần làm

Mỗi việc đều viết test trước. Mỗi giai đoạn tự chạy được và kiểm tra được.

**Giai đoạn 1: kb thành nơi quản lý và Agent API (personal-kb)**
1. Token agent và xác thực: bảng `agent_token` (hash, quyền, thu hồi), guard cho route `/agent/*`, bảng `agent_call`. Test: thiếu hoặc sai token thì 401, thiếu quyền thì 403, token đã thu hồi thì 401.
2. `GET /agent/daytrading/context` và "agent last seen". Test: đủ các phần, đúng thứ tự.
3. `POST /agent/daytrading/plans`, chuyển từ import, dùng lại `checkPlans`. Test như test import hiện có.
4. Yêu cầu "phân tích ngay": bảng `dt_request`, nút trên trang, route claim/done. Test: một yêu cầu chỉ một lần claim được.
5. Đề xuất bài học: route agent, duyệt trên trang.
6. Lịch chấm điểm mỗi giờ, tách khỏi lượt phân tích.
7. Gỡ phần Claude API, bộ quy tắc, backtest, AI credit (code và UI), dọn env, cập nhật docs.
8. Trang Cài đặt: tạo và thu hồi token, nhật ký gọi API, trạng thái agent.

**Giai đoạn 2: agent Day Trader (studio-hq)**
1. Thêm `trader` vào roster, `invest_analyze`, `isInvestKind` lọc khỏi phần game.
2. MCP `invest`: tool giá Binance (chuyển code và test) cùng tool `kb_*` (HTTP client, test với kb giả).
3. Handler `invest_analyze`: chạy agent với prompt planner, chỉ dùng MCP và WebSearch; handler nộp kế hoạch lên kb. Guard test: chỉ thêm `mcp__invest__*`.
4. Lịch 07:05 và vòng hỏi kb mỗi 5 phút. Test với đồng hồ giả.
5. Chat với Day Trader (dùng lại `staff/chat.ts`).
6. `invest_lessons` hằng tuần; handler gửi bài học lên kb (`POST lessons`).

**Giai đoạn 3: lệnh thật (personal-kb, khi bạn có key sàn và đã có HTTPS)**
1. Bảng `dt_order` cùng vòng đời: chờ duyệt → đã gửi → khớp một phần hoặc toàn bộ → TP/SL/huỷ.
2. Binance client có ký (HMAC, key từ env), chỉ dùng endpoint spot order và OCO; có test với server giả.
3. Kiểm tra giới hạn §7, có test cho từng giới hạn; duyệt tay, dừng khẩn cấp, tự về `dry` khi chạm lỗ tối đa.
4. Đồng bộ trạng thái lệnh từ Binance mỗi phút; Journal tính theo giá khớp thật, tách khỏi kết quả chạy thử.
5. Tab Orders; tool `kb_place_order` và `kb_cancel_order` cho agent.

## 9. Để lại cho người làm

- Tên bảng, cột và route cụ thể theo quy ước repo (UUID v7, mỗi entity một file, migration, contracts).
- Cách studio-hq lưu `KB_AGENT_TOKEN` (`.env.local`) và cách hiện trạng thái kết nối kb trên trang Đội ngũ.
- Thứ tự gỡ code cũ, miễn là sau mỗi commit typecheck, depcruise và test đều qua.
