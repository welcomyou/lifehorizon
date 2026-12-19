# Dữ liệu thị trường cho LifeHorizon

Mô hình v4 lấy mẫu các đoạn lịch sử 24–48 tháng. Mỗi đoạn chọn đều một trong sáu thị trường cổ phiếu, rồi chọn đều một điểm bắt đầu hợp lệ của thị trường đó. Cách lấy mẫu giữ thứ tự các tháng trong đoạn và cho mỗi thị trường trọng số ngang nhau. Một năm khủng hoảng không được gán sẵn vào đường mô phỏng. Cách lấy mẫu dựa trên [block bootstrap](https://doi.org/10.1080/01621459.1994.10476870).

## Nguồn và cách tạo lại dữ liệu

Tải các tệp vào cùng một thư mục. Chuỗi kết thúc ở tháng 12/2025. Tải tệp gốc ngày 13/11/2026.

| Tệp | Nguồn và biến đổi |
| --- | --- |
| `shiller.xls` | [Robert J. Shiller — US Stock Market Data](https://shillerdata.com/). Dùng chỉ số tổng lợi suất thực nhân CPI để khôi phục chuỗi danh nghĩa. Mức chỉ số từ 01/1871. |
| `AU.csv`, `DE.csv`, `GB.csv`, `JP.csv`, `KR.csv` | OECD, Financial Market — Share Prices, tải từ FRED bằng nút Download Data. Các mã [Úc](https://fred.stlouisfed.org/series/SPASTT01AUM661N), [Đức](https://fred.stlouisfed.org/series/SPASTT01DEM661N), [Anh](https://fred.stlouisfed.org/series/SPASTT01GBM661N), [Nhật](https://fred.stlouisfed.org/series/SPASTT01JPM661N), [Hàn Quốc](https://fred.stlouisfed.org/series/SPASTT01KRM661N). Mức chỉ số từ 12/1957–01/1981 tùy nước, tính bằng nội tệ. Chuỗi OECD là chỉ số giá. Lấy biến động đã loại mức tăng trưởng của từng chuỗi để kết hợp với giả định CAGR của hồ sơ. |
| `gold.xlsx` | [World Bank — Commodity Price Data, Pink Sheet](https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/world-bank-commodities-price-data-the-pink-sheet). Tệp `CMO-Historical-Data-Monthly.xlsx`, cột Gold trong sheet Monthly Prices. Dùng lợi suất từ 01/1972 để tham chiếu biến động vàng trong thời kỳ giá thả nổi. |
| `vnd.csv` | [BIS — Bilateral exchange rates](https://data.bis.org/topics/XRU?m=232), [tệp CSV](https://stats.bis.org/api/v1/data/BIS,WS_XRU,1.0/M.VN.?format=csv). Nhân giá vàng USD với tỷ giá VND/USD trung bình tháng để có giá VND. Riêng 08/2025 dùng tỷ giá cuối tháng vì thiếu trung bình. Dùng lợi suất từ 01/1994. |

Chạy `python scripts/build-market-history.py <thư_mục_dữ_liệu>` với NumPy, pandas, openpyxl và xlrd. Tệp JavaScript chứa lợi suất log tháng làm tròn ở đơn vị 0,00001. App đọc tệp này ngay cả khi chạy offline.

Dữ liệu dài hạn của [Jordà, Knoll, Kuvshinov, Schularick và Taylor — The Rate of Return on Everything, 1870–2015](https://doi.org/10.1093/qje/qjz012) được dùng để đối chiếu độ lớn của các năm cổ phiếu và nhà đất. Đối chiếu dùng bản [JST R6](https://www.macrohistory.net/database/), tải ngày 13/11/2026. Chuỗi JST gốc không được đóng gói trong app.

## Hiệu chỉnh và giới hạn

- Cổ phiếu và vàng dùng cùng đoạn ngày lịch sử nếu đủ dữ liệu. Vàng ưu tiên chuỗi quy đổi VND, sau đó là USD. Các đoạn cổ phiếu quá cũ dùng một đoạn vàng VND lấy độc lập. Vàng phản ánh giá chuẩn quốc tế quy đổi, không mô hình hóa phần chênh riêng của giá vàng nội địa. Cổ phiếu quốc tế là nguồn tham chiếu biến động cho chỉ số/quỹ đa dạng hóa. Dùng [MSCI Vietnam](https://www.msci.com/indexes/index/136647/msci-vietnam-index) để đối chiếu độ lớn của biến động Việt Nam.
- Mô hình lấy mức tăng trưởng log tháng từ CAGR của hồ sơ. ETF dùng độ lệch chuẩn lợi suất log tháng nhân √12. Mẫu lịch sử chung 12.000 tháng dùng để hiệu chỉnh mức biến động và tăng trưởng sau khi nén các giá trị cực đoan. Đường hiện tại được khớp riêng với CAGR và xấp xỉ độ lệch chuẩn yêu cầu. Vàng vẫn giới hạn hệ số khuếch đại ở 1,25 lần. Lượt kiểm tra rủi ro để CAGR từng đường tự biến thiên.
- Biên 12 tháng trượt mặc định là −65% đến +120% cho cổ phiếu và −40% đến +120% cho vàng. Tham chiếu cổ phiếu có các giai đoạn hồi phục hiếm trên +100%, như Anh và Hàn Quốc. Vàng quy đổi VND từ 1994 có biên khoảng −27% đến +68%. Chuỗi vàng USD từ 1972 có đợt tăng gần +197% trong 12 tháng. Các biên của app thu hẹp những đợt rất hiếm này và ngăn ghép đoạn hoặc khuếch đại tạo ra mức vượt xa dữ liệu tham chiếu. Lợi suất tháng được nén dần khi gần biên, có xét 11 tháng trước đó, kể cả qua chỗ ghép.
- BĐS dùng mô hình giả định có giới hạn, với biên 12 tháng mặc định từ −35% đến +50%. Đối chiếu JST R6 giai đoạn 1950–2020 có phân vị 1% và 99% của tăng giá nhà danh nghĩa khoảng −12% và +37%. Biên BĐS là giả định cho mô phỏng giá, bao gồm độ phân tán có thể lớn hơn chỉ số nhà toàn quốc. Giá giao dịch của từng lô và thời gian bán phụ thuộc vị trí, pháp lý và thanh khoản.
- Nếu CAGR nhập vượt biên mặc định, biên cùng phía dịch đến mức CAGR để app vẫn xử lý được cấu hình đã lưu. Đường sinh mới ở Tab 6 có thêm điều kiện khớp CAGR nhập. Các điểm người dùng kéo trực tiếp và đường đã lưu vẫn được coi là kịch bản do hồ sơ đặt.
- Chạy `npm run diagnostics` để đối chiếu các phân vị lịch sử và 1.000 đường rủi ro 40 năm, seed 12345. Lệnh đo phân phối của mô hình. Tỷ lệ các trường hợp trong mẫu phụ thuộc dữ liệu, giả định CAGR và độ biến động của hồ sơ.

## Đối chiếu

Mẫu cấu hình mặc định gồm 40.000 năm mô phỏng cho mỗi tài sản. Phân vị P10–P90 của lợi suất năm là −20,2% đến +46,4% cho cổ phiếu và −12,1% đến +34,2% cho vàng. Khoảng 0,62% số năm cổ phiếu giảm quá 50% và 2,13% tăng quá 80%. Vàng tăng quá 80% trong khoảng 0,75% số năm. Hai tài sản đều giữ các biến động sâu khi xét nhiều năm liên tiếp.

Để đối chiếu với một chuỗi ngoài bộ sinh, lấy giá cuối tháng của VN-Index từ [VNDIRECT](https://dstock.vndirect.com.vn/tong-quan/API/stock-chart-popup), từ 08/2017 đến 12/2025. P10–P90 của lợi suất 12 tháng trượt là −19,9% đến +42,2% trên 89 cửa sổ. Mẫu này bao gồm COVID-19 và năm 2022, nhưng quá ngắn để ước lượng đáng tin cậy tần suất của các năm hiếm. Biên và tần suất trong mô hình là hiệu chỉnh dựa trên dữ liệu quốc tế, không phải ước lượng xác suất riêng của VN-Index.
