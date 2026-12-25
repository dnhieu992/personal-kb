# Day Trading v4: Claude tự quyết định, học theo từng coin

Ngày: 2026-12-25, bản 2 (đã soát lại, xem §14). Trạng thái: đang làm bước 1. **Đã có code: tab Review và nhập lịch sử cũ** (§7.1), **số liệu từng coin** (§4.1). Chưa có: phần Claude viết (§4.2) và mọi thứ từ bước 2.

> Thay §9 (Swing Trader) của `day-trading-v3.md` và `studio-hq/docs/superpowers/specs/2026-12-22-swing-trader-design.md`.
> Giữ nguyên kiến trúc v3: agent trong studio-hq gọi kb một chiều qua Agent API, kb giữ toàn bộ dữ liệu, key sàn và lệnh thật.
>
> Ký hiệu: **[Bạn]** = bạn đã nói hoặc đã chọn. **[Đề xuất]** = tôi tự chọn, bạn sửa được.

## 1. Ý định

- **[Bạn]** Claude là người đưa ra và điều chỉnh quyết định. Các bộ tín hiệu tính bằng công thức đã thử nhiều lần, không hiệu quả.
- **[Bạn]** Chỉ spot, vốn nhỏ, không stop loss. Giá đi ngược thì có thể DCA. Trọng tâm là quản lý vốn, nên chấp nhận tín hiệu rủi ro tương đối, kể cả bắt đáy khi rủi ro giảm tiếp không quá lớn.
- **[Bạn]** Để biết "không quá lớn" là bao nhiêu, Claude giữ kiến thức riêng của từng coin trong Setup: giá coin đó thường di chuyển thế nào.
- **[Bạn]** Claude học ngược lại từ chính quyết định của nó, và từ đánh giá của bạn (Good / Medium / Bad kèm nhận xét) trên các lệnh đã qua.

Phân vai: **code đo và giữ giới hạn, Claude phán đoán và quyết định, bạn duyệt.**

## 2. Mục tiêu, không làm, phải tránh

**Mục tiêu**
- Mỗi coin có một hồ sơ: số liệu do code đo từ lịch sử giá, nhận định do Claude viết và sửa dần.
- Mỗi đề xuất nói rõ: mua ở đâu, DCA ở đâu, chốt ở đâu, xấu thì xuống tới đâu, điều gì khiến Claude đổi ý.
- Mọi đề xuất đều được chấm, kể cả cái bạn bỏ qua.
- Đủ bằng chứng thì bạn bật cho Claude tự đặt lệnh (giai đoạn B).

**Không làm**
- Short, margin, futures, stop loss tự động.
- Huấn luyện mô hình. "Học" ở đây là hồ sơ và bài học bằng chữ, được đọc lại ở mỗi lần quyết định.
- Cho Claude chơi lại quá khứ để chấm điểm: nó có thể đã biết giá sau đó.

**Phải tránh**
- Tỷ lệ thắng đẹp giả: không có SL thì lệnh lỗ không bao giờ đóng. Mọi con số phải tính cả lỗ đang treo.
- Dồn hết vốn vào một coin đang rơi.
- Rút bài học từ một hai lần may mắn.
- Ép ra lệnh mỗi ngày. "Hôm nay không làm gì" là câu trả lời hợp lệ.

## 3. Các cách đã cân nhắc

**Mức tự quyết**
- A. Claude đề xuất, bạn duyệt. **[Bạn] chọn để bắt đầu.**
- B. Claude tự đặt lệnh trong trần vốn. **[Bạn] chuyển sang khi đủ bằng chứng (§9).**
- C. Chạy giấy rồi mới dùng tiền thật. Không chọn; việc theo dõi trên giấy được gộp vào A.

**Nhịp làm việc**
1. Mỗi sáng một lần: rẻ, nhưng coin sập buổi chiều thì sáng hôm sau mới biết.
2. Mỗi sáng, và khi có biến động. **[Bạn] chọn:** bắt đáy và DCA thường đến giữa ngày.
3. Mỗi giờ mọi coin: tốn hạn mức nhất, dễ giao dịch quá nhiều.

**Lưu ở đâu** **[Đề xuất]**
- Nhét vào `dt_signal`: signal bắt buộc có SL và chấm theo R (lãi trên khoảng SL), không còn nghĩa khi bỏ SL.
- **Bảng mới (chọn):** signal cũ giữ nguyên làm lịch sử, chỉ đọc.

## 4. Hồ sơ từng coin

### 4.1 Số liệu (code đo)

**Đã làm.** Tính trong kb (bản đầu ghi là studio-hq; kb đã có sẵn danh sách coin và nguồn nến, nên không phụ thuộc máy Mac), từ nến ngày Binance, từ lúc coin niêm yết. Tính lại khi đã quá 7 ngày hoặc có coin mới. Xem ở Setup → Profile; agent đọc ở `GET /agent/daytrading/coins/facts`.

| Nhóm | Nội dung |
|---|---|
| Giảm tiếp | Khi coin đã giảm 10/20/30/40/50% từ đỉnh 30 ngày: trong 30 ngày sau, giá xuống thêm bao nhiêu ở mức giữa, mức xấu (80%) và mức rất xấu (95%). **Số chính lấy từ cả nhóm coin**, số riêng của coin đặt cạnh |
| Hồi lại | Từ mỗi mức đó: tỷ lệ hồi 10% trước khi giảm thêm 10%, và số ngày thường cần |
| Đợt giảm sâu | Các đợt giảm từ 30%: bao lâu về lại đỉnh 30 ngày trước đó, bao nhiêu đợt chưa về |
| Nhịp ngày | Biên độ ngày bình thường và bất thường (mức 95%) |
| Theo BTC | Mức đi cùng BTC, và khi BTC giảm 1% thì coin thường giảm bao nhiêu |
| Dữ liệu | Số ngày lịch sử, **số đợt riêng biệt** đứng sau mỗi con số |

- Đếm theo **đợt**, không theo ngày: 20 ngày liên tiếp trong cùng một cú giảm là một đợt.
- Mức rất xấu (95%) và các mức giảm từ 40% trở lên chỉ dùng số của nhóm: mỗi coin có quá ít đợt (giữa bảng là 14 đợt ở mức 40%, 5 đợt ở mức 50%).

**Vì sao số chính là của nhóm:** đã thử trên 23 coin. Dự đoán "giảm tiếp" bằng lịch sử riêng của từng coin **không tốt hơn** dùng chung cả nhóm (sai số 4,98 so với 4,98 / 4,94 so với 4,82 / 4,87 so với 4,76 khi coin đã giảm 10 / 20 / 30%). Vậy kiến thức riêng của từng coin, nếu có ích, phải nằm ở phần Claude viết (§4.2): vùng giá, tin tức, tính cách. §7 đo xem phần đó có ích thật không.

**Thử trên quá khứ (phần này backtest được):** đi qua từng đợt cũ, chỉ dùng dữ liệu trước ngày đó để tính "mức xấu 80%", rồi xem giá thật có dừng trên mức đó khoảng 80% số lần không. Kết quả với số của nhóm: đạt 82–84% ở các mốc 10 đến 40% (khoảng 3.700 lần trên 23 coin), 78% ở mốc 50% (88 lần), nên con số này dùng được. Nhưng nó dao động theo năm, từ 65% (2020) tới 100% (2023): trong một cú sập chung, mức xấu bị thủng nhiều hơn hẳn. Kết quả hiện trên hồ sơ và Claude cũng thấy.

### 4.2 Nhận định (Claude viết)

Tối đa 3.000 ký tự, tiếng Việt, theo mục: *cách di chuyển · vùng giá đáng chú ý · điều hay kéo giá · nên và không nên với coin này*.

- Mỗi ý gắn nhãn **giả thuyết** hoặc **đã kiểm chứng**. Muốn thành "đã kiểm chứng" phải dẫn ít nhất 3 đợt hoặc quyết định khác nhau.
- Mỗi lần sửa lưu một phiên bản, xem lại và khôi phục được.
- Có ô **ghi chú của bạn**: Claude đọc được nhưng không sửa được.

## 5. Trần vốn (kb giữ, Claude không vượt được)

Bạn nhập trong Setup → Settings. **Để trống thì Claude chưa được đề xuất mua.** Tôi không điền sẵn, vì đây là quyết định về tiền của bạn.

| Mục | Ý nghĩa |
|---|---|
| Tổng vốn (USDT) | Phần tiền dành cho agent |
| Tối đa mỗi coin (USDT) | Tính cả lần mua đầu và mọi lần DCA |
| Số lần mua tối đa mỗi coin | Gồm lần đầu |
| Số coin giữ cùng lúc | |

- **Đã dùng** = giá vốn phần đang giữ + lệnh mua đang chờ + **các mức DCA chưa dùng của mọi kế hoạch đã duyệt**, tính mọi nguồn (Claude, bạn đặt trên trang, bạn đặt tay trên sàn). Giá giảm không làm "trống" thêm chỗ.
- **Phải giữ sẵn tiền DCA ngay khi duyệt lần mua đầu**, vì altcoin rơi cùng nhau: từ 2021, khi BTC giảm từ 15% trong 30 ngày thì 69% altcoin cùng lúc giảm từ 20%. Mở 5 coin cùng ngày, khả năng ít nhất 4 coin cần hết tiền DCA trong 30 ngày là 18% (theo kế hoạch mẫu ở §13), không phải 3% như khi chúng độc lập. Không giữ sẵn thì hết tiền đúng lúc cần nhất.
- Trang hiện thêm **"nếu mọi coin cùng về mức xấu"**: tổng lỗ treo, USDT và % tổng vốn.
- **Số lần mua** chỉ đếm lần mua còn đang giữ hoặc đang chờ. Đếm cả lần đã bán thì một coin giao dịch lâu sẽ bị khóa vĩnh viễn.
- kb kiểm tra hai lần: khi nhận đề xuất và **khi bạn bấm duyệt**, vì trạng thái có thể đã đổi.
- Lệnh bạn tự đặt tay không bị chặn, nhưng vẫn tính vào phần đã dùng.

## 6. Cách Claude quyết định

### 6.1 Buổi sáng (07:00, sau khi nến ngày đóng)

Một lượt chạy cho mọi coin đang bật:
1. Code chuẩn bị bảng tóm tắt: giá, đang giảm bao nhiêu từ đỉnh, số "giảm tiếp" tương ứng, vị thế đang giữ, vốn còn lại, kế hoạch hiện tại, bài học.
2. Claude xem BTC và toàn bộ bảng, chọn tối đa 5 coin đáng xem kỹ **[Đề xuất]**. Coin đang giữ luôn được xem, không tính vào 5.
3. Với các coin đó, Claude tự đọc nến, sổ lệnh, tin tức.
4. Claude cập nhật kế hoạch từng coin, và chỉ khi thấy đáng mới gửi đề xuất.

Không còn cổng BTC, breakout hay công thức vào lệnh. BTC yếu là thông tin để cân nhắc, không phải lệnh cấm.

### 6.2 Kế hoạch của từng coin

Mỗi coin có một kế hoạch đang hiệu lực, sửa là lưu phiên bản mới:
- Thái độ: *quan tâm / đang giữ / tránh*, và lý do.
- Vùng muốn mua, vùng DCA, vùng chốt.
- **Mức đánh thức** trên và dưới: giá chạm thì gọi Claude dậy.
- Điều gì xảy ra thì Claude đổi ý.

### 6.3 Khi có biến động

Mỗi giờ code trong studio-hq kiểm tra giá, **không gọi Claude**. Claude chỉ được gọi khi:
- giá chạm mức đánh thức;
- coin đi quá biên độ bất thường của chính nó trong 24 giờ;
- BTC đi quá biên độ bất thường: một lượt chung cho mọi coin.

Giới hạn **[Đề xuất]**: các coin bị kích hoạt trong cùng một giờ gộp thành **một** lượt gọi; tối đa 4 lượt mỗi ngày, trong đó 2 lượt cuối chỉ dành cho coin đang giữ hoặc BTC; mỗi coin tối đa 1 lần trong 6 giờ. Nếu gọi riêng từng coin thì hết lượt đúng ngày sập: từ 2024 có 9% số ngày hơn 4 coin cùng biến động bất thường, cao nhất 23 coin.

**Điều kiện để việc này có tác dụng**
- **Luồng riêng trong worker.** Hiện mọi việc xếp chung một hàng, một việc làm game có thể chiếm hàng giờ và làm lỡ cú giảm.
- **Hạn mức riêng.** Trader đang dùng chung trần 80% hạn mức tuần với đội game: đội game dùng nhiều thì trader ngừng theo. Cho trader trần riêng 90% **[Đề xuất]**.
- **Báo khi hỏng.** Hiện một việc định kỳ lỗi 2 lần liền sẽ tự tắt trong im lặng. Với trader thì phải báo cho bạn, không tự tắt.
- **Thông báo (§6.5).** Claude thức dậy lúc 2 giờ sáng mà bạn không biết thì cũng như không.

### 6.4 Các loại đề xuất

| Loại | Khi duyệt thì kb làm gì |
|---|---|
| **Mua** (mở mới hoặc DCA) | Đặt limit buy, có hạn chờ tối đa 7 ngày (mức DCA trong cả kế hoạch: 30 ngày). Khớp xong thì đặt limit bán ở giá chốt, không SL. **Với DCA: khớp xong thì dời giá chốt của mọi lần mua trước theo luôn**, không cần duyệt thêm |
| **Dời giá chốt** | Đổi giá bán của mọi lần mua đang giữ của coin đó |
| **Bán ngay** | Bán vị thế theo giá thị trường. Claude chỉ được đề xuất khi vị thế đang có lãi sau phí **[Đề xuất]** |
| **Hủy lệnh chờ** | Hủy các mức mua chưa khớp khi lý do mua không còn |
| **Cảnh báo** | Không tự làm gì. Dùng khi coin bị hack, sắp hủy niêm yết, mất chốt giá. Thẻ có sẵn nút bán để bạn quyết nhanh |

- Claude **không tự đề xuất cắt lỗ** vì giá giảm. Với tin xấu nghiêm trọng, nó gửi cảnh báo để bạn quyết.
- **Vị thế kẹt quá 90 ngày** **[Đề xuất]**: Claude gửi một bản xem lại, nói lý do mua ban đầu còn đúng không và vốn đang kẹt bao nhiêu. Bạn quyết, không có gì tự bán.
- Mỗi coin chỉ có một đề xuất chờ duyệt. Cái mới thay cái cũ.
- Nút Duyệt bị khóa khi đề xuất hết hạn, hoặc khi **giá đã rơi xuống dưới mức DCA kế tiếp**: lệnh sẽ khớp ngay trong một tình huống khác hẳn lúc Claude viết. Giá tăng lên thì không cần khóa, lệnh chỉ nằm chờ.

Một đề xuất mua gồm: các mức mua (giá, số USDT, giá chốt sau khi mức đó khớp), **mức xấu** trong 30 ngày mà Claude tin 80% giá không xuống dưới, số ngày dự kiến tới giá chốt, độ tự tin, lý do, và điều khiến nó đổi ý.

**Hai nút duyệt** **[Đề xuất]**
- **Approve buy #1:** chỉ đặt lần mua đầu. Tới mức DCA, Claude xem lại rồi đề xuất, bạn duyệt lần nữa.
- **Approve whole plan:** đặt luôn mọi mức DCA thành lệnh chờ trên sàn, chờ tối đa 30 ngày. Khớp được cả khi bạn ngủ, máy Mac tắt hay hết hạn mức Claude. Đổi lại, nếu có tin rất xấu thì lệnh có thể khớp trước khi ai kịp xem; trần mỗi coin giới hạn thiệt hại.

Code tính thêm và hiện cạnh đó: nếu giá về mức xấu và rất xấu (số của nhóm, §4.1), vị thế lỗ bao nhiêu USDT, bằng bao nhiêu % tổng vốn. Đây là câu trả lời cho "rủi ro giảm tiếp lớn hay không".

### 6.5 Thông báo

Kb đã có sẵn phần gửi Telegram (đang dùng cho học tiếng Anh). Dùng lại nó để báo: đề xuất mới, cảnh báo, lệnh khớp hoặc chốt, agent mất liên lạc quá 26 giờ. Tin nhắn có link mở thẳng thẻ đề xuất; **không duyệt được từ Telegram**. Có thể gửi vào nhóm riêng, tách khỏi nhóm học tiếng Anh.

## 7. Học từ kết quả

**Chấm (code, không tốn Claude).** Mỗi đề xuất mua được xem lại sau 7 ngày, 30 ngày, và khi vị thế đóng:
- giá thấp nhất thật so với mức xấu đã đoán;
- có tới giá chốt không, sau bao lâu;
- lãi lỗ **tính cả phần đang treo**, số ngày vốn bị kẹt.

**Nhóm đối chứng (code).** Với mỗi giai đoạn, code cho 1.000 "người mua bừa" chọn coin và ngày ngẫu nhiên trong danh sách của bạn, dùng đúng kiểu kế hoạch của Claude. Claude phải hơn họ thì mới gọi là có ích. Tương tự, mức xấu Claude đoán được so với mức xấu tính từ số của nhóm: nếu Claude không đoán tốt hơn, trang nói thẳng điều đó.

**Bản chạy giấy.** Mỗi đề xuất mở vị thế được code chạy đúng như kế hoạch đã viết, từ đó tới khi bán hết: khớp khi giá chạm mức, DCA và chốt như đã ghi, phí 0,1% mỗi chiều. Nhờ vậy cái bạn bỏ qua vẫn có kết quả. Thận trọng: nến giờ vừa chạm mức mua vừa chạm giá chốt thì chỉ tính là mua.

**Rút bài học (Claude, mỗi Chủ nhật).** Claude đọc các đề xuất đã chấm, lý do bạn bỏ qua, rồi:
- sửa nhận định của coin liên quan, có dẫn quyết định làm bằng chứng;
- ghi bài học chung vào notebook khi có ít nhất 5 quyết định ủng hộ, **thuộc ít nhất 3 tuần khác nhau** **[Đề xuất]**: các coin chạy cùng nhau nên 5 lệnh trong một tuần chỉ như một bằng chứng;
- hạ hoặc xóa ý đã bị thực tế bác bỏ.

Mỗi lần quyết định, Claude luôn thấy thành tích của chính nó, ví dụ: "10 lần gần nhất bạn đoán mức xấu, 4 lần giá thủng: bạn đang quá lạc quan".

### 7.1 Bạn đánh giá lệnh cũ (tab Review)

**[Bạn]** Một tab để duyệt lại các lệnh trong quá khứ: chọn **Good / Medium / Bad** và một ô nhận xét. Chỉ vậy.

- **Mỗi thẻ là một vị thế**, tức lần mua đầu và mọi lần DCA của nó, không phải từng lệnh lẻ **[Đề xuất]**. Các lần mua được đánh số để bạn nhắc tới trong nhận xét, ví dụ "lần 2 mua quá sớm".
- **Có cả vị thế đang giữ** **[Đề xuất]**. Không có SL thì lệnh kẹt không bao giờ đóng; nếu chỉ duyệt lệnh đã đóng, Claude sẽ chỉ thấy lệnh có lãi.
- **Có cả lệnh bạn tự mua**, kể cả đặt tay trên sàn. Đây là nguồn học tốt nhất về cách bạn chơi.
- **Cần nhập thêm lịch sử cũ.** Mặc định kb chỉ lấy lệnh đặt tay từ 20/12/2026, nên hiện tab này sẽ gần như trống. Việc đầu tiên là thử xem API BingX cho đọc lùi bao xa (chưa xác minh được, tài liệu của họ không đọc được bằng máy); nếu ngắn thì bạn xuất file lịch sử từ BingX rồi tải lên. Lệnh cũ nằm ở **bảng riêng, chỉ để đánh giá**: trộn vào lệnh hiện tại sẽ làm sai cách chia lệnh bán và lãi lỗ. **Đã làm:** nút **Load older orders** đọc lùi từng tuần, tối đa một năm, dừng khi sàn từ chối hoặc 12 tuần liền không có lệnh; phí lệnh cũ ước lượng 0,1% mỗi chiều. Chưa làm: tải file lên.
- Đánh giá là về **quyết định**, không phải về lãi lỗ: lệnh lỗ vẫn có thể Good. Sửa lại lúc nào cũng được. Vị thế có thêm lần mua sau khi bạn đánh giá thì được nhắc xem lại.

**Claude học từ đó thế nào**
1. Code dựng lại bối cảnh lúc mua, chỉ dùng nến trước thời điểm đó: đã giảm bao nhiêu từ đỉnh, BTC ra sao, khoảng cách giữa các lần DCA. Diễn biến **sau** khi mua được ghi thành phần riêng, để Claude không lẫn điều biết trước với điều biết sau.
2. Claude đọc đánh giá, nhận xét và bối cảnh, rồi viết trang **Your style** (tối đa 2.000 ký tự): bạn thích kiểu vào lệnh nào, ghét điều gì, DCA thưa hay dày, chốt sớm hay muộn. Mỗi ý dẫn vị thế làm bằng chứng. Bạn sửa được trang này.
3. Nhận xét riêng về một coin thì vào nhận định của coin đó (§4.2).
4. Mọi lần quyết định sau đều đọc trang này, và mỗi đề xuất ghi một dòng "hợp hay trái với cách bạn chơi".

**Khi đánh giá trái với số liệu** (ví dụ bạn chấm Good cho kiểu mua hay bị kẹt vốn), Claude phải nói ra kèm con số, không lặng lẽ làm theo cũng không lặng lẽ bỏ qua.

Cập nhật vào Chủ nhật cùng phần rút bài học, hoặc ngay khi bạn bấm **Learn now**. Kb không gọi được vào studio-hq, nên nút này để lại yêu cầu (dùng lại bảng `dt_request` có sẵn) và agent lấy ở lần kiểm tra mỗi giờ kế tiếp.

## 8. Màn hình

Chữ giao diện tiếng Anh, phân tích tiếng Việt như hiện nay. Tab **Signals** đổi thành **Proposals**; signal cũ nằm trong mục History.

```
Capital  used 240 / 1,000 USDT   ·   3 of 5 coins   ·   Agent 12 min ago
(số trong hình chỉ để minh họa)

┌ SOL · BUY (new) ───────────────────────────── expires in 3 d ┐
│ Buy 95.0 · 40 USDT      Target 104 (+9.5%)     Confidence: medium │
│ DCA plan   88 · 40 USDT → target 99      80 · 60 USDT → target 93 │
│ Bad case   81  → −9 USDT (0.9% of capital)                        │
│ Very bad   70  → −26 USDT (2.6%)     based on 14 past drops       │
│ Vì sao: ...            Đổi ý nếu: ...                             │
│         [Skip]  [Edit]  [Approve buy #1]  [Approve whole plan]    │
└───────────────────────────────────────────────────────────────────┘

Today: tổng quan của Claude · coin đang theo dõi và mức đánh thức
If every coin hits its bad case: −74 USDT (7.4% of capital)
Track record: Claude hơn 63% người mua bừa · đoán mức xấu tốt hơn/kém hơn số của nhóm
```

Tab **Review** (mở ra là các vị thế chưa đánh giá; lọc được theo coin và theo đánh giá):

```
Unreviewed 12 · All                                    [Learn now]
┌ AVAX · Closed · 14/11 → 22/11 · +3.20 USDT ──────── [chart] ┐
│ #1 14/11 mua 6.40 · 30 USDT   (Exchange)                     │
│ #2 17/11 mua 5.90 · 30 USDT   (App)                          │
│   ( Good )  ( Medium )  ( Bad )                              │
│   [ Nhận xét...                                          ]   │
└──────────────────────────────────────────────── Saved ───────┘
```

- Chọn đánh giá là lưu ngay; nhận xét tự lưu khi rời ô. Nhận xét không bắt buộc.
- Nút biểu đồ mở chart có sẵn, đã đánh dấu các lần mua.

Các phần còn lại:

- **Skip** hỏi lý do, không bắt buộc. Lý do đó được đưa vào phần học.
- **Edit** đổi giá và số tiền trước khi duyệt. kb lưu cả bản của Claude lẫn bản bạn sửa.
- **Setup:** mỗi coin thêm nút **Profile** mở hồ sơ (§4). Settings thêm phần trần vốn (§5).
- Phần "Nearest to a signal", cổng BTC và "How it trades" bị bỏ.
- Phải dùng được trên điện thoại, vì bạn có thể cần duyệt khi đang ở ngoài.

## 9. Từ A sang B

> **Cập nhật 2026-12-25: bạn chọn làm B sớm, theo từng coin.** Mỗi coin có công tắc "Claude trades" (mặc định tắt hết) kèm
> trần vốn riêng. Coin nào bật thì Claude tự phân tích, đặt mua, DCA, dời TP và bán, không hỏi. Khác bản thiết kế: Claude **được
> bán lỗ** khi thấy lý do vào lệnh không còn (vẫn không có stop loss tự động). Đã có: trần vốn từng coin, tối đa 5 lệnh sống và
> 6 lệnh mua mỗi ngày, nút Stop everything, nhật ký quyết định có lý do. Chưa có: HTTPS, Telegram, chạy giấy và nhóm đối chứng.
> Bảng điều kiện dưới đây vì vậy chỉ còn là thước đo để xem Claude làm có tốt không, không còn là cửa chặn.

Trang hiện bảng điều kiện, cái nào đạt thì đánh dấu:
- 30 đề xuất mở vị thế đã qua mốc **30 ngày**, trải trên ít nhất 8 tuần. Thực tế khoảng 12 tuần;
- kết quả chạy giấy, tính cả lỗ treo, **hơn 90% người mua bừa** cùng giai đoạn (§7);
- kết quả đó không âm;
- mức xấu Claude đoán **không kém** mức tính từ số của nhóm;
- chưa lần nào vượt trần vốn;
- trang chạy HTTPS.

Đủ điều kiện cũng **không tự bật**. Bạn bật tay trên trang; token của agent không bật được. Trước khi làm B sẽ có bản thiết kế riêng cho: nút dừng khẩn cấp, giới hạn lệnh mỗi ngày, và cách xử lý khi máy Mac tắt.

**Vì sao đổi so với bản 1.** Bản 1 đòi hơn "mua rồi giữ", không âm, và mức xấu đúng 70%. Thử trên dữ liệu từ 2021 với coin và ngày chọn **ngẫu nhiên**:
- người mua bừa vẫn đạt cả ba điều kiện trong 15% các giai đoạn 8 tuần;
- riêng "không âm" thì họ đạt 91% khi BTC tăng, 33% khi BTC giảm: nó đo thị trường, không đo Claude;
- một dự đoán mức xấu tốt vẫn trượt mốc 70% trong 31% các giai đoạn, vì mọi coin thủng cùng lúc.

So với người mua bừa **trong cùng giai đoạn** thì thị trường tăng hay giảm không còn làm lệch kết quả.

30 đề xuất vẫn là ít. Nó đủ để thấy Claude làm bậy, chưa đủ để chứng minh nó có lợi thế lâu dài.

## 10. Kỹ thuật

**Bảng mới trong kb** (UUID v7, mỗi entity một file, có migration):

| Bảng | Nội dung |
|---|---|
| `dt_coin_facts` | số liệu từng coin và của cả nhóm (json), ngày tính |
| `dt_agent_doc` | mọi thứ Claude viết: nhận định từng coin, Your style, bài học chung; mỗi lần sửa một phiên bản, kèm bằng chứng và ghi chú của bạn |
| `dt_coin_plan` | kế hoạch từng coin; dòng mới nhất là đang hiệu lực |
| `dt_proposal` | loại, nội dung, model, trạng thái (`pending / approved / skipped / expired / replaced`), bản bạn sửa, lý do bỏ qua, kết quả chấm và chạy giấy |
| `dt_capital` | trần vốn, một dòng |
| `dt_position_review` | lệnh mua đầu của vị thế, đánh giá (`good / medium / bad`), nhận xét, số lần mua lúc đánh giá, ngày sửa |
| `dt_past_trade` | lịch sử BingX cũ, chỉ để đánh giá (§7.1) |

Dùng lại: `dt_run` cho tổng quan mỗi lượt chạy, `dt_request` cho nút Learn now.

`dt_position_review` gắn với **lệnh mua đầu**, không với id vị thế: vị thế được gộp lại mỗi lần đọc nên id có thể đổi khi sàn đồng bộ thêm lệnh cũ.

`dt_order` thêm cột `proposalId` (có thể null). Gộp vị thế DCA dùng lại `groupRuns`; đặt lệnh dùng lại `placeBuy` và `setExits`, cả hai đã chạy được với SL trống.

**Lỗi có sẵn cần sửa trước khi dời giá chốt thường xuyên:** `setExits` coi vị thế là đã đóng nếu lệnh chốt cũ đã khớp **một phần** lúc bị hủy, phần coin còn lại biến mất khỏi trang (`close()` thì xử lý đúng trường hợp này). Thấy khi đọc code, chưa có test cho trường hợp đó.

`TelegramService` đang nằm trong module tiếng Anh; chuyển sang `platform/` để dùng chung, đúng quy tắc của `isolated/`.

**Agent API**
- `read`: hồ sơ, kế hoạch, đề xuất, vị thế, vốn còn lại, đánh giá của bạn.
- `write`: số liệu, nhận định, kế hoạch, đề xuất, kết quả chấm. Không có quyền ghi vào ghi chú của bạn hay trần vốn.
- Duyệt, bỏ qua, sửa trần vốn, đánh giá vị thế: chỉ phiên đăng nhập web.

**studio-hq**
- `invest/profile/` (số liệu và phần thử trên quá khứ), `invest/shadow.ts` (chạy giấy), `invest/watch.ts` (canh giá): hàm thuần, có test.
- Việc mới: `invest_wake`, `invest_profile`. `invest_analyze` và `invest_lessons` viết lại prompt và schema.
- Lượt phân tích đọc web nên **không có công cụ đặt lệnh**. Handler gửi đề xuất, không phải agent. Nội dung web là dữ liệu, không phải chỉ dẫn.
- Prompt nhận số liệu kèm số đợt đứng sau nó, để Claude biết con số nào yếu.

**Luật swing cũ:** ngừng chạy khi v4 lên. Setup swing còn dở được chấm tới khi kết thúc. Code swing giữ lại tới khi v4 ổn định, để quay lại được.

**Lệnh bạn đang giữ:** tính vào trần vốn và Claude quản lý như vị thế bình thường (có thể đề xuất DCA, dời chốt). TP/SL đang đặt không bị đụng tới nếu bạn chưa duyệt.

## 11. Thứ tự làm

Mỗi bước dùng được ngay và kiểm tra được.

1. **Tab Review và hồ sơ coin.** Chưa đụng tới lệnh.
   - Review làm trước: nhập lịch sử cũ (§7.1), rồi tới thẻ đánh giá. Bạn có thể đánh giá trong lúc tôi làm phần còn lại.
   - Hồ sơ: số liệu, thử trên quá khứ, Claude viết nhận định đầu tiên và trang Your style, nút Profile. Bạn đọc và xem có đúng với hiểu biết của bạn không.
2. **HTTPS, trần vốn và đề xuất.** HTTPS trước, vì từ bước này trang duyệt lệnh tiền thật (xem §13). Rồi tới bảng, API, tab Proposals, thông báo Telegram, sửa lỗi `setExits`, **chạy giấy và nhóm đối chứng**, lượt buổi sáng kiểu mới; dừng luật swing. Có đo ngay từ đề xuất đầu tiên.
3. **Canh giá:** luồng riêng và đánh thức giữa ngày.
4. **Học:** bài học hằng tuần, Track record đầy đủ và bảng điều kiện sang B.

Mốc 8 tuần tính từ đề xuất đầu tiên ở bước 2.

Trước bước 1: code `invest/` trong studio-hq hiện **chưa được commit**, cần commit để có đường quay lại.

## 12. Kiểm thử

- Số liệu: chuỗi giá biết trước đáp án; gộp đợt đúng; nến "tương lai" không làm đổi kết quả tính tại ngày cũ.
- Trần vốn: sát mức, vượt mức, hai lần duyệt cùng lúc, lệnh đặt tay trên sàn, vốn đổi giữa lúc đề xuất và lúc duyệt.
- Đề xuất: hết hạn, bị thay, sửa rồi duyệt, sàn từ chối, khớp một phần, dưới mức lệnh tối thiểu của sàn.
- Dời giá chốt: lệnh chốt cũ khớp một phần thì phần còn lại vẫn được theo dõi; DCA khớp thì mọi lần mua dời theo.
- Nhóm đối chứng: cùng hạt giống cho cùng kết quả; người mua bừa so với chính họ thì nằm quanh 50%.
- Chạy giấy: không khớp, chỉ khớp mức đầu, khớp mọi mức, chạm mua và chốt trong cùng nến.
- Đánh thức: đúng giới hạn số lần, không gọi lặp khi giá dao động quanh mức.
- Review: đánh giá còn đúng chỗ khi vị thế được gộp lại, có thêm lần mua thì nhắc xem lại, bối cảnh lúc mua không dùng nến về sau.
- Quyền: token của agent không duyệt, không sửa trần vốn, không sửa ghi chú hay đánh giá của bạn.
- Lệnh thật chỉ thử bằng sàn giả lập hoặc client giả, không dùng tiền thật trong test.

**Người làm tự quyết:** thuật toán gộp đợt, bố cục chi tiết, cách rút gọn bảng tóm tắt cho vừa prompt, tên file.

## 13. Rủi ro cần biết, và câu hỏi còn mở

**Rủi ro**
- Chưa có bằng chứng chắc chắn rằng LLM tự đọc giá thì có lãi (tài liệu swing đã dẫn FINSABER, Alpha Arena). 12 setup đầu do Claude chọn giá lỗ 5,35R, dù điều kiện lúc đó khác nhiều.
- Không SL cộng DCA nghĩa là khi một coin không hồi, phần vốn của coin đó có thể kẹt rất lâu hoặc mất gần hết. Trần mỗi coin là thứ duy nhất giới hạn việc này. Đo thử bằng một kế hoạch mẫu (mua 3 lần, cách nhau 8%, chốt +8% trên giá trung bình), mua bừa từ 2021: sau một năm **95% lần mua đóng có lãi**, nhưng 5% còn kẹt đang lỗ trung bình 58%, nên tính chung chỉ lãi khoảng 1,3% số tiền dành cho mỗi kế hoạch. Tỷ lệ thắng gần như không nói lên điều gì; phần hơn phải đến từ việc Claude chọn đúng coin và đúng lúc.
- **Trang đang chạy HTTP** và đã đặt được lệnh thật: mật khẩu đăng nhập đi qua mạng không mã hóa. Rủi ro này có từ trước v4, và nặng hơn khi bạn duyệt lệnh bằng điện thoại ở ngoài.
- Mọi con số trong tài liệu này đo trên 23 coin phổ biến còn sống tới hôm nay (không phải đúng danh sách của bạn), nên thực tế có thể xấu hơn. "Mức rất xấu" không phải là đáy.
- Máy Mac tắt thì không canh giá. Lệnh đã đặt trên sàn vẫn chạy.

**Cần bạn chọn, không chặn bước 1**
- HTTPS: bạn có tên miền để trỏ về VPS không? Không có thì dùng Tailscale (chỉ thiết bị của bạn vào được trang).
- Telegram: gửi vào nhóm cũ hay tạo nhóm riêng?

Đây là công cụ hỗ trợ quyết định, không phải lời khuyên đầu tư.

## 14. Đã soát lại những gì (2026-12-25)

Đối chiếu với code của hai repo, và đo trên nến ngày Binance của 23 coin từ lúc niêm yết. Mức xấu tính bằng cách chỉ dùng dữ liệu trước từng thời điểm; các đợt cách nhau ít nhất 30 ngày.

| Bản 1 | Vấn đề | Bản 2 |
|---|---|---|
| Không có thông báo | Bạn không biết để duyệt, nên canh giá giữa ngày gần như vô ích | Telegram, từ bước 2 |
| DCA phải chờ duyệt | Lỡ khi bạn ngủ hoặc Mac tắt | Thêm nút duyệt cả kế hoạch |
| Trần vốn chỉ tính tiền đã dùng | Các coin rơi cùng lúc, hết tiền DCA | Giữ sẵn tiền DCA |
| DCA khớp nhưng giá chốt cũ đứng yên | Phải duyệt thêm lần nữa | Dời theo luôn |
| Điều kiện sang B | Người mua bừa vẫn đạt 15% số lần | So với người mua bừa cùng giai đoạn |
| Dự đoán 30 ngày, chấm ở 7 ngày | Chấm khi chưa có kết quả | Chấm ở 30 ngày |
| Số riêng từng coin là số chính | Không tốt hơn số của nhóm | Nhóm là số chính |
| "Lệnh cũ đã có sẵn" | Mặc định chỉ có từ 20/12 | Nhập lịch sử cũ |
| Tối đa 4 lần gọi, tính từng coin | Hết lượt đúng ngày sập | Gộp theo giờ, để dành cho coin đang giữ |
| Đếm mọi lần mua của vị thế | Khóa coin vĩnh viễn | Chỉ đếm lần còn giữ hoặc đang chờ |
| 8 bảng mới | Trùng nhau | 7 bảng, tính cả bảng lịch sử cũ; dùng lại 2 bảng có sẵn |
