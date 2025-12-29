const express = require('express');
const axios = require('axios');
const cheerio = require('cheerio');

const app = express();
const PORT = 3000;

const axiosInstance = axios.create({
    headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
});

// Hàm chung cho XSMN và XSMT
async function scrapeSouthAndCentral(url) {
    try {
        const { data } = await axiosInstance.get(url);
        const $ = cheerio.load(data);
        
        const mainTable = $('table.bkqmiennam').first();
        if (!mainTable.length) return null;

        const results = [];
        const date = mainTable.find('.ngay').first().text().trim();

        // 1. Tìm tất cả các cột tỉnh (mỗi cột là một table.rightcl)
        const provinceColumns = mainTable.find('table.rightcl');

        // 2. Lấy tên tỉnh từ mỗi cột
        provinceColumns.each((i, col) => {
            const name = $(col).find('.tinh a').text().trim();
            if (name) {
                results.push({ name, prizes: {} });
            }
        });

        // 3. Lấy danh sách key của giải theo đúng thứ tự từ cột trái
        const prizeNameMapping = {
            'giải tám': 'g8', 'giải bảy': 'g7', 'giải sáu': 'g6', 'giải năm': 'g5',
            'giải tư': 'g4', 'giải ba': 'g3', 'giải nhì': 'g2', 'giải nhất': 'g1', 'giải đặc biệt': 'db'
        };
        const prizeKeys = [];
        mainTable.find('.leftcl td[class^="giai"]').each((i, el) => {
            const labelText = $(el).text().trim().toLowerCase();
            if (prizeNameMapping[labelText]) {
                prizeKeys.push(prizeNameMapping[labelText]);
            }
        });

        // 4. Lặp qua từng cột tỉnh và gán giải thưởng
        provinceColumns.each((colIndex, col) => {
            // Tìm tất cả các ô chứa giải trong cột tỉnh này
            $(col).find('td[class^="giai"]').each((rowIndex, cell) => {
                const prizeKey = prizeKeys[rowIndex];
                if (prizeKey && results[colIndex]) {
                    // Các số nằm trong thẻ <div>
                    const numbers = $(cell).find('div').map((_, div) => $(div).text().trim()).get();
                    results[colIndex].prizes[prizeKey] = numbers.filter(n => n); // Lọc bỏ các chuỗi rỗng
                }
            });
        });

        return { date, results };
    } catch (error) {
        console.error(`Lỗi Scraping tại ${url}:`, error.message);
        return null;
    }
}

// Hàm riêng cho XSMB (vì có cấu trúc khác)
async function scrapeNorth(url) {
    try {
        const { data } = await axiosInstance.get(url);
        const $ = cheerio.load(data);

        const mainTable = $('table.bkqmienbac').first();
        if (!mainTable.length) return null;

        const prizes = {};
        const date = mainTable.find('span.tngay').first().text().replace('Ngày:', '').trim();
        
        const prizeMap = {
            'giaidbl': 'đb', 'giai1l': 'g1', 'giai2l': 'g2', 'giai3l': 'g3',
            'giai4l': 'g4', 'giai5l': 'g5', 'giai6l': 'g6', 'giai7l': 'g7',
        };

        mainTable.find('td[class$="l"]').each((i, labelCell) => {
            const $labelCell = $(labelCell);
            const labelKey = $labelCell.attr('class');

            if (labelKey && prizeMap[labelKey]) {
                const prizeLabel = prizeMap[labelKey];
                const numbers = [];
                
                const valueCell = $labelCell.next();
                const numberElements = valueCell.find('div');

                numberElements.each((j, numEl) => {
                    const numberText = $(numEl).text().trim();
                    if(numberText) {
                        numbers.push(numberText);
                    }
                });

                prizes[prizeLabel] = numbers;
            }
        });
        
        const result = { name: "Miền Bắc", prizes };
        return { date, results: [result] };

    } catch (error) {
        console.error("Lỗi nghiêm trọng khi cào XSMB:", error.message);
        return null;
    }
}

// Hàm xử lý request chung, có hỗ trợ xem theo ngày
const handleScrapeRequest = async (req, res, scrapeFunction, region) => {
    const { date } = req.query;
    let url;

    const defaultUrls = {
        'mien-nam': 'https://www.minhngoc.net.vn/ket-qua-xo-so/mien-nam.html',
        'mien-trung': 'https://www.minhngoc.net.vn/ket-qua-xo-so/mien-trung.html',
        'mien-bac': 'https://www.minhngoc.net.vn/ket-qua-xo-so/mien-bac.html'
    };

    if (date) {
        // Validate date format dd-mm-yyyy
        if (!/^\d{2}-\d{2}-\d{4}$/.test(date)) {
            return res.status(400).json({ status: "error", message: "Định dạng ngày không hợp lệ. Vui lòng sử dụng dd-mm-yyyy." });
        }
        url = `https://www.minhngoc.net.vn/ket-qua-xo-so/${region}/${date}.html`;
    } else {
        url = defaultUrls[region];
    }

    console.log(`Đang cào dữ liệu từ: ${url}`);
    const data = await scrapeFunction(url);
    
    if (data && data.results.length > 0 && Object.keys(data.results[0].prizes).length > 0) {
        res.json({ status: "success", ...data });
    } else {
        res.status(404).json({ status: "error", message: `Không thể lấy dữ liệu cho ngày đã chọn hoặc ngày đó không có kết quả. URL: ${url}` });
    }
};

app.get('/api/v1/xsmn', (req, res) => {
    handleScrapeRequest(req, res, scrapeSouthAndCentral, 'mien-nam');
});

app.get('/api/v1/xsmt', (req, res) => {
    handleScrapeRequest(req, res, scrapeSouthAndCentral, 'mien-trung');
});

app.get('/api/v1/xsmb', (req, res) => {
    handleScrapeRequest(req, res, scrapeNorth, 'mien-bac');
});

app.listen(PORT, () => {
    console.log(`Server is running!`);
    console.log(`Endpoints:`);
    console.log(`  - XSMN: http://localhost:${PORT}/api/v1/xsmn`);
    console.log(`  - XSMT: http://localhost:${PORT}/api/v1/xsmt`);
    console.log(`  - XSMB: http://localhost:${PORT}/api/v1/xsmb`);
    console.log(`\nThêm '?date=dd-mm-yyyy' vào cuối URL để xem theo ngày. Ví dụ: /api/v1/xsmn?date=01-01-2024`);
});