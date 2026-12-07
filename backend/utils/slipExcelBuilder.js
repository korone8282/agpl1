const zlib = require('zlib');

// ==========================================
// MINIMAL ZERO-DEPENDENCY ZIP WRITER (STORE / DEFLATE)
// ==========================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, 'utf8');
        const rawBuf = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
        const compressedBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
        const crc = crc32(rawBuf);

        // Local file header (30 bytes + name)
        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034b50, 0); // signature
        localHeader.writeUInt16LE(20, 4); // version needed
        localHeader.writeUInt16LE(0, 6); // flags
        localHeader.writeUInt16LE(8, 8); // compression method: deflate
        localHeader.writeUInt16LE(0, 10); // mod time
        localHeader.writeUInt16LE(0x5421, 12); // mod date
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressedBuf.length, 18);
        localHeader.writeUInt32LE(rawBuf.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28); // extra len

        localParts.push(localHeader, nameBuf, compressedBuf);

        // Central directory header (46 bytes + name)
        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014b50, 0); // signature
        centralHeader.writeUInt16LE(20, 4); // version made by
        centralHeader.writeUInt16LE(20, 6); // version needed
        centralHeader.writeUInt16LE(0, 8); // flags
        centralHeader.writeUInt16LE(8, 10); // method: deflate
        centralHeader.writeUInt16LE(0, 12); // mod time
        centralHeader.writeUInt16LE(0x5421, 14); // mod date
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressedBuf.length, 20);
        centralHeader.writeUInt32LE(rawBuf.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30); // extra len
        centralHeader.writeUInt16LE(0, 32); // comment len
        centralHeader.writeUInt16LE(0, 34); // disk start
        centralHeader.writeUInt16LE(0, 36); // internal attr
        centralHeader.writeUInt32LE(0, 38); // external attr
        centralHeader.writeUInt32LE(offset, 42); // local header offset

        centralParts.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressedBuf.length;
    }

    const centralDirBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
    eocd.writeUInt16LE(0, 4); // disk num
    eocd.writeUInt16LE(0, 6); // start disk
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDirBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20); // comment len

    return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function escapeXml(val) {
    return String(val === null || val === undefined ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function sanitizeSheetName(name) {
    const cleaned = String(name || 'Sheet1')
        .replace(/[\\/?*[\]:]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return (cleaned || 'Sheet1').slice(0, 31);
}

function colLetter(colIdx1Based) {
    let n = colIdx1Based;
    let s = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        s = String.fromCharCode(65 + rem) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

function cellStr(ref, text, styleIdx) {
    const val = String(text === null || text === undefined ? '' : text);
    return `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
}

function cellNum(ref, num, styleIdx) {
    const n = Number(num);
    const safe = isNaN(n) ? 0 : n;
    return `<c r="${ref}" s="${styleIdx}"><v>${safe}</v></c>`;
}

function cellFormula(ref, formula, cachedNum, styleIdx) {
    const n = Number(cachedNum);
    const safe = isNaN(n) ? 0 : n;
    return `<c r="${ref}" s="${styleIdx}"><f>${escapeXml(formula)}</f><v>${safe}</v></c>`;
}

function cellEmpty(ref, styleIdx) {
    return `<c r="${ref}" s="${styleIdx}"/>`;
}

function packageWorkbook({ sheetName, stylesXml, sheetXml }) {
    const safeSheet = sanitizeSheetName(sheetName);
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000"/></bookViews>
  <sheets><sheet name="${escapeXml(safeSheet)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    return createZipBuffer([
        { name: '[Content_Types].xml', content: contentTypes },
        { name: '_rels/.rels', content: rootRels },
        { name: 'xl/workbook.xml', content: workbookXml },
        { name: 'xl/_rels/workbook.xml.rels', content: wbRels },
        { name: 'xl/styles.xml', content: stylesXml },
        { name: 'xl/worksheets/sheet1.xml', content: sheetXml }
    ]);
}

// ==========================================
// 1. KITCHEN REQUISITION ("Process Check List") EXCEL BUILDER
//    Exact format of: Kitchen Requisiton/<Buyer>/<Product>.xlsx
//    Ingredients WITHOUT loss factor (edibleQuantity)
// ==========================================
function buildKitchenRequisitionExcel({
    productName = '',
    dateStr = '',
    targetYieldKg = 0,
    ingredients = []
}) {
    // Style indices for Kitchen Requisition:
    // Fonts:
    //  0: Calibri 11
    //  1: Arial 12 Bold
    //  2: Arial 12 Regular
    //  3: Calibri 12 Bold
    //  4: Calibri 12 Regular
    //  5: Cambria 12 Bold
    // Borders:
    //  0: none
    //  1: all thin
    //  2: top medium, left medium, right medium, bottom thin (title box top)
    //  3: left medium, right medium, top thin, bottom thin
    //  4: left medium, right thin, top thin, bottom thin
    //  5: left thin, right medium, top thin, bottom thin
    //  6: left medium, right thin, top thin, bottom medium
    //  7: left thin, right thin, top thin, bottom medium
    //  8: left thin, right medium, top thin, bottom medium
    //  9: left medium, right thin, top medium, bottom thin
    // 10: left thin, right thin, top medium, bottom thin
    // 11: left thin, right medium, top medium, bottom thin
    // NumFmts:
    //  165: _(* #,##0.000_);_(* \(#,##0.000\);_(* "-"??_);_(@_)
    //  167: 0;[Red]0
    //  168: _(* #,##0_);_(* \(#,##0\);_(* "-"??_);_(@_)
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="165" formatCode="_(* #,##0.000_);_(* \(#,##0.000\);_(* &quot;-&quot;??_);_(@_)"/>
    <numFmt numFmtId="167" formatCode="0;[Red]0"/>
    <numFmt numFmtId="168" formatCode="_(* #,##0_);_(* \(#,##0\);_(* &quot;-&quot;??_);_(@_)"/>
  </numFmts>
  <fonts count="6">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><name val="Arial"/></font>
    <font><sz val="12"/><name val="Arial"/></font>
    <font><b/><sz val="12"/><name val="Calibri"/></font>
    <font><sz val="12"/><name val="Calibri"/></font>
    <font><b/><sz val="12"/><name val="Cambria"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="12">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <border><left style="medium"/><right style="medium"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <border><left style="medium"/><right style="medium"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <border><left style="medium"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <border><left style="thin"/><right style="medium"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <border><left style="medium"/><right style="thin"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <border><left style="thin"/><right style="medium"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <border><left style="medium"/><right style="thin"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <border><left style="thin"/><right style="medium"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="22">
    <!-- 0: Default -->
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <!-- 1: Row 1-2 Title Banner (Arial 12 Bold, Center, All Thin) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 2: Row 3 Left (Date) Arial 12 Bold, Left, All Thin -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 3: Table Header Center Wrap (Arial 12 Bold, All Thin) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 4: Batch Numbers 1-9 Header (Arial 12 Bold, Int Fmt, All Thin) -->
    <xf numFmtId="168" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 5: S.No Cell (Arial 12, Center, All Thin, 0;[Red]0) -->
    <xf numFmtId="167" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 6: Ingredient Name Cell (Arial 12, Left, Wrap, All Thin) -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 7: AGPL Code / Unit Cell (Arial 12, Center, All Thin) -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 8: Quantity Cell (Arial 12, 3-decimal fmt, Right/Center, All Thin) -->
    <xf numFmtId="165" fontId="2" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 9: Grid Blank Cell (Arial 12, All Thin) -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 10: Summary Label Bold Left (Arial 12 Bold, All Thin) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 11: Summary Qty Bold (Arial 12 Bold, 3-decimal fmt, All Thin) -->
    <xf numFmtId="165" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <!-- 12: Footer Bold No Border (Cambria 12 Bold, Left) -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 13: Row 3 Product Name Bold Left (Arial 12 Bold, All Thin) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 14: Header Left Medium -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 15: Header Right Medium -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 16: S.No Left Medium -->
    <xf numFmtId="167" fontId="2" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 17: Right Col (P) Medium Right -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 18: Bottom Left Medium -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="6" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 19: Bottom Mid Medium (Bold Label) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="7" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 20: Bottom Mid Medium (Blank) -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="7" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 21: Bottom Right Medium -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="8" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

    const rowsXml = [];
    const merges = [];

    // Row 1: ALIMENTS GLOBAL PRIVATE LIMITED (A1:P1)
    {
        const cells = [cellStr('A1', 'ALIMENTS GLOBAL PRIVATE LIMITED', 1)];
        for (let c = 2; c <= 16; c++) cells.push(cellEmpty(`${colLetter(c)}1`, 1));
        rowsXml.push(`<row r="1" ht="24" customHeight="1">${cells.join('')}</row>`);
        merges.push('A1:P1');
    }

    // Row 2: Process Check List (A2:P2)
    {
        const cells = [cellStr('A2', 'Process Check List', 1)];
        for (let c = 2; c <= 16; c++) cells.push(cellEmpty(`${colLetter(c)}2`, 1));
        rowsXml.push(`<row r="2" ht="22" customHeight="1">${cells.join('')}</row>`);
        merges.push('A2:P2');
    }

    // Row 3: Date (A3:J3) | Product Name (K3:P3)
    {
        const dateLabel = dateStr ? `Date: ${dateStr}` : 'Date:                                                                           ';
        const cells = [cellStr('A3', dateLabel, 2)];
        for (let c = 2; c <= 10; c++) cells.push(cellEmpty(`${colLetter(c)}3`, 2));
        cells.push(cellStr('K3', `Product Name: ${productName}`, 13));
        for (let c = 12; c <= 16; c++) cells.push(cellEmpty(`${colLetter(c)}3`, 13));
        rowsXml.push(`<row r="3" ht="20" customHeight="1">${cells.join('')}</row>`);
        merges.push('A3:J3');
        merges.push('K3:P3');
    }

    // Rows 4-7: Header Block
    merges.push('A4:A7', 'B4:B7', 'C4:C7', 'D4:D7', 'E4:E7');
    {
        // Row 4
        const r4 = [
            cellStr('A4', 'S.No.', 14),
            cellStr('B4', 'Ingredients', 3),
            cellStr('C4', 'AGPL CODE', 3),
            cellStr('D4', 'Quantity as per Recipe', 3),
            cellStr('E4', 'Unit', 3),
            cellStr('F4', 'Batch No.', 3)
        ];
        for (let b = 1; b <= 9; b++) r4.push(cellNum(`${colLetter(6 + b)}4`, b, 4));
        r4.push(cellStr('P4', 'Remark', 15));
        rowsXml.push(`<row r="4" ht="18" customHeight="1">${r4.join('')}</row>`);

        // Row 5: COOKING TEMP.
        const r5 = [cellEmpty('A5', 14), cellEmpty('B5', 3), cellEmpty('C5', 3), cellEmpty('D5', 3), cellEmpty('E5', 3), cellStr('F5', 'COOKING TEMP.', 3)];
        for (let c = 7; c <= 15; c++) r5.push(cellEmpty(`${colLetter(c)}5`, 9));
        r5.push(cellEmpty('P5', 17));
        rowsXml.push(`<row r="5" ht="22.5" customHeight="1">${r5.join('')}</row>`);

        // Row 6: COOKING START TIME
        const r6 = [cellEmpty('A6', 14), cellEmpty('B6', 3), cellEmpty('C6', 3), cellEmpty('D6', 3), cellEmpty('E6', 3), cellStr('F6', 'COOKING START TIME', 3)];
        for (let c = 7; c <= 15; c++) r6.push(cellEmpty(`${colLetter(c)}6`, 9));
        r6.push(cellEmpty('P6', 17));
        rowsXml.push(`<row r="6" ht="31" customHeight="1">${r6.join('')}</row>`);

        // Row 7: COOKING END TIME
        const r7 = [cellEmpty('A7', 14), cellEmpty('B7', 3), cellEmpty('C7', 3), cellEmpty('D7', 3), cellEmpty('E7', 3), cellStr('F7', 'COOKING END TIME', 3)];
        for (let c = 7; c <= 15; c++) r7.push(cellEmpty(`${colLetter(c)}7`, 9));
        r7.push(cellEmpty('P7', 17));
        rowsXml.push(`<row r="7" ht="31.5" customHeight="1">${r7.join('')}</row>`);
    }

    // Ingredient rows starting at Row 8
    let rowIdx = 8;
    const firstIngRow = 8;
    let totalEdibleWeight = 0;

    ingredients.forEach((ing, idx) => {
        const qty = parseFloat((Number(ing.kitchenQtyKg) || 0).toFixed(4));
        totalEdibleWeight += qty;
        const unit = ing.unit || 'kg';
        const cells = [
            cellNum(`A${rowIdx}`, idx + 1, 16),
            cellStr(`B${rowIdx}`, ing.materialName || '', 6),
            cellStr(`C${rowIdx}`, ing.materialCode || '', 7),
            cellNum(`D${rowIdx}`, qty, 8),
            cellStr(`E${rowIdx}`, unit, 7)
        ];
        for (let c = 6; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 9));
        cells.push(cellEmpty(`P${rowIdx}`, 17));
        rowsXml.push(`<row r="${rowIdx}" ht="33" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    });

    const lastIngRow = Math.max(firstIngRow, rowIdx - 1);

    // 2 blank buffer rows just like original template
    for (let b = 0; b < 2; b++) {
        const cells = [cellEmpty(`A${rowIdx}`, 16)];
        for (let c = 2; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 9));
        cells.push(cellEmpty(`P${rowIdx}`, 17));
        rowsXml.push(`<row r="${rowIdx}" ht="28" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Summary Row 1: Total Ingredient Wt.
    {
        const totalSum = parseFloat(totalEdibleWeight.toFixed(4));
        const cells = [
            cellEmpty(`A${rowIdx}`, 16),
            cellStr(`B${rowIdx}`, 'Total Ingredient Wt.', 10),
            cellEmpty(`C${rowIdx}`, 9),
            ingredients.length > 0
                ? cellFormula(`D${rowIdx}`, `SUM(D${firstIngRow}:D${lastIngRow})`, totalSum, 11)
                : cellNum(`D${rowIdx}`, 0, 11),
            cellStr(`E${rowIdx}`, 'kg', 7)
        ];
        for (let c = 6; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 9));
        cells.push(cellEmpty(`P${rowIdx}`, 17));
        rowsXml.push(`<row r="${rowIdx}" ht="33" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Summary Row 2: Avg. Yield/Batch
    {
        const yieldNum = parseFloat((Number(targetYieldKg) || 0).toFixed(4));
        const cells = [
            cellEmpty(`A${rowIdx}`, 16),
            cellStr(`B${rowIdx}`, 'Avg. Yield/Batch', 10),
            cellEmpty(`C${rowIdx}`, 9),
            cellNum(`D${rowIdx}`, yieldNum, 11),
            cellStr(`E${rowIdx}`, 'kg', 7)
        ];
        for (let c = 6; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 9));
        cells.push(cellEmpty(`P${rowIdx}`, 17));
        rowsXml.push(`<row r="${rowIdx}" ht="33" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Sign-off Row 1: Signed By Cook
    {
        const cells = [
            cellEmpty(`A${rowIdx}`, 16),
            cellStr(`B${rowIdx}`, 'Signed By Cook', 10)
        ];
        for (let c = 3; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 9));
        cells.push(cellEmpty(`P${rowIdx}`, 17));
        rowsXml.push(`<row r="${rowIdx}" ht="28" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Sign-off Row 2: Recepie checked by Kitchen Incharge (bottom medium border)
    {
        const cells = [
            cellEmpty(`A${rowIdx}`, 18),
            cellStr(`B${rowIdx}`, 'Recepie checked by Kitchen Incharge', 19)
        ];
        for (let c = 3; c <= 15; c++) cells.push(cellEmpty(`${colLetter(c)}${rowIdx}`, 20));
        cells.push(cellEmpty(`P${rowIdx}`, 21));
        rowsXml.push(`<row r="${rowIdx}" ht="31" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Blank spacer row
    rowIdx++;

    // Document control footer row
    {
        const r = rowIdx;
        const cells = [
            cellStr(`A${r}`, 'REC-AGPL-QA-01-07', 12),
            cellStr(`E${r}`, 'Issue No: 01', 12),
            cellStr(`H${r}`, 'Revision No.: 01', 12),
            cellStr(`O${r}`, 'Issue Date: 04/11/2022 ', 12)
        ];
        rowsXml.push(`<row r="${r}" ht="20" customHeight="1">${cells.join('')}</row>`);
        merges.push(`A${r}:B${r}`, `E${r}:F${r}`, `H${r}:J${r}`, `O${r}:P${r}`);
    }

    const lastRow = rowIdx;
    const colsXml = `<cols>
    <col min="1" max="1" width="8.45" customWidth="1"/>
    <col min="2" max="2" width="32.45" customWidth="1"/>
    <col min="3" max="3" width="11.5" customWidth="1"/>
    <col min="4" max="4" width="15.27" customWidth="1"/>
    <col min="5" max="5" width="6.5" customWidth="1"/>
    <col min="6" max="6" width="16.5" customWidth="1"/>
    <col min="7" max="7" width="11" customWidth="1"/>
    <col min="8" max="9" width="10.54" customWidth="1"/>
    <col min="10" max="10" width="11.54" customWidth="1"/>
    <col min="11" max="11" width="10.82" customWidth="1"/>
    <col min="12" max="12" width="10.73" customWidth="1"/>
    <col min="13" max="13" width="10.82" customWidth="1"/>
    <col min="14" max="14" width="12.18" customWidth="1"/>
    <col min="15" max="15" width="11.82" customWidth="1"/>
    <col min="16" max="16" width="13.5" customWidth="1"/>
  </cols>`;

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:P${lastRow}"/>
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  ${colsXml}
  <sheetData>${rowsXml.join('')}</sheetData>
  <mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
  <pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

    return packageWorkbook({
        sheetName: productName || 'Kitchen Requisition',
        stylesXml,
        sheetXml
    });
}

// ==========================================
// 2. STORE SLIP ("REQUISITION SLIP") EXCEL BUILDER
//    Exact format of: StoreSlip/<Buyer>/<Product>.xlsx
//    Ingredients AFTER loss factor (edibleQuantity * lossFactor)
//    Includes live Excel formula =F{r}/$F$5*$G$5 in Column G
// ==========================================
function buildStoreSlipExcel({
    productName = '',
    buyerName = '',
    dateStr = '',
    issueSlipNo = '',
    batchNo = '',
    baseRefValue = 1,
    targetRefValue = 1,
    ingredients = []
}) {
    // Fonts matching StoreSlip/Uttishta/Creamy Alfredo Sauce.xlsx:
    //  0: Calibri 11
    //  1: Times New Roman 22 Bold (Company Title)
    //  2: Times New Roman 18 Bold (REQUISITION SLIP)
    //  3: Times New Roman 14 Bold (Metadata & Headers & Footer Code)
    //  4: Times New Roman 14 Regular (S.No, Required Qty)
    //  5: Times New Roman 12 Bold (Issue Slip, Date, B.No, Signatures, Footer)
    //  6: Calibri 12 Regular (Material Description)
    //  7: Arial 10 Regular (Unit)
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="165" formatCode="_(* #,##0.000_);_(* \(#,##0.000\);_(* &quot;-&quot;??_);_(@_)"/>
    <numFmt numFmtId="166" formatCode="0.000"/>
    <numFmt numFmtId="167" formatCode="0;[Red]0"/>
  </numFmts>
  <fonts count="8">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="22"/><name val="Times New Roman"/></font>
    <font><b/><sz val="18"/><name val="Times New Roman"/></font>
    <font><b/><sz val="14"/><name val="Times New Roman"/></font>
    <font><sz val="14"/><name val="Times New Roman"/></font>
    <font><b/><sz val="12"/><name val="Times New Roman"/></font>
    <font><sz val="12"/><name val="Calibri"/></font>
    <font><sz val="10"/><name val="Arial"/></font>
  </fonts>
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
  </fills>
  <borders count="13">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <!-- 2: Top Left Medium -->
    <border><left style="medium"/><right style="thin"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <!-- 3: Top Mid Medium -->
    <border><left style="thin"/><right style="thin"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <!-- 4: Top Right Medium -->
    <border><left style="thin"/><right style="medium"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <!-- 5: Left Medium -->
    <border><left style="medium"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <!-- 6: Right Medium -->
    <border><left style="thin"/><right style="medium"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <!-- 7: Bottom Left Medium -->
    <border><left style="medium"/><right style="thin"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <!-- 8: Bottom Mid Medium -->
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <!-- 9: Bottom Right Medium -->
    <border><left style="thin"/><right style="medium"/><top style="thin"/><bottom style="medium"/><diagonal/></border>
    <!-- 10: Banner Top Left-Right Medium -->
    <border><left style="medium"/><right style="medium"/><top style="medium"/><bottom style="thin"/><diagonal/></border>
    <!-- 11: Banner Mid Left-Right Medium -->
    <border><left style="medium"/><right style="medium"/><top style="thin"/><bottom style="thin"/><diagonal/></border>
    <!-- 12: Sig Top thin, no bottom -->
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom/><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="28">
    <!-- 0: Default -->
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <!-- 1: Company Name Banner (TNR 22 Bold Center, Top Med) -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 2: Banner Mid Top Med -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 3: Banner Right Top Med -->
    <xf numFmtId="0" fontId="1" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 4: Subtitle Left Med (TNR 18 Bold Center) -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 5: Subtitle Mid Thin -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 6: Subtitle Right Med -->
    <xf numFmtId="0" fontId="2" fillId="0" borderId="6" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 7: Meta Left Med (Product Name, TNR 14 Bold Left Wrap) -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 8: Meta Mid Thin (Order Ref / No. Of Batch, TNR 14 Bold Center Wrap) -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 9: Meta Right Med (Date, TNR 12 Bold Left Wrap) -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="6" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 10: Meta Issue Slip (TNR 12 Bold Left) -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 11: B.NO. Row Left Med (TNR 12 Bold Left) -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 12: Table Header Left Med (TNR 14 Bold Center Wrap) -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="5" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 13: Table Header Mid (TNR 14 Bold Center Wrap) -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 14: Table Header Right Med (TNR 14 Bold Center Wrap) -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="6" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <!-- 15: Data S.No Left Med (TNR 14 Center, 0;[Red]0) -->
    <xf numFmtId="167" fontId="4" fillId="0" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 16: Data Material Description (Calibri 12 Left Wrap) -->
    <xf numFmtId="0" fontId="6" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <!-- 17: Data Blank Thin -->
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 18: Data Base Qty Col F (0.000, TNR 14 Center) -->
    <xf numFmtId="166" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 19: Data Scaled Qty Col G (Accounting 0.000, TNR 14 Center) -->
    <xf numFmtId="165" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 20: Data Unit Col H (Arial 10 Center) -->
    <xf numFmtId="0" fontId="7" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 21: Data Right Med Col J -->
    <xf numFmtId="0" fontId="4" fillId="0" borderId="6" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <!-- 22: Sig Box Text (TNR 12 Bold Left Top) -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
    <!-- 23: Sig Bottom Left Med -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="7" xfId="0" applyFont="1" applyBorder="1"/>
    <!-- 24: Sig Bottom Mid Med -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="8" xfId="0" applyFont="1" applyBorder="1"/>
    <!-- 25: Sig Bottom Right Med -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="9" xfId="0" applyFont="1" applyBorder="1"/>
    <!-- 26: Footer Code Bold TNR 14 No Border -->
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <!-- 27: Footer Meta Bold TNR 12 No Border -->
    <xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

    const safeBase = Number(baseRefValue) > 0 ? Number(baseRefValue) : 1;
    const safeTarget = Number(targetRefValue) >= 0 ? Number(targetRefValue) : safeBase;
    const ratio = safeBase > 0 ? safeTarget / safeBase : 1;

    const rowsXml = [];
    const merges = [];

    // Row 2: Top margin row (matches template A2:J33 structure)
    rowsXml.push(`<row r="2" ht="13.5" customHeight="1"/>`);

    // Row 3: ALIMENTS GLOBAL PRIVATE LIMITED (A3:J3)
    {
        const cells = [cellStr('A3', 'ALIMENTS GLOBAL PRIVATE LIMITED', 1)];
        for (let c = 2; c <= 9; c++) cells.push(cellEmpty(`${colLetter(c)}3`, 2));
        cells.push(cellEmpty('J3', 3));
        rowsXml.push(`<row r="3" ht="27.75" customHeight="1">${cells.join('')}</row>`);
        merges.push('A3:J3');
    }

    // Row 4: REQUISITION SLIP (A4:J4)
    {
        const cells = [cellStr('A4', 'REQUISITION SLIP', 4)];
        for (let c = 2; c <= 9; c++) cells.push(cellEmpty(`${colLetter(c)}4`, 5));
        cells.push(cellEmpty('J4', 6));
        rowsXml.push(`<row r="4" ht="22.5" customHeight="1">${cells.join('')}</row>`);
        merges.push('A4:J4');
    }

    // Row 5: Metadata bar
    {
        const dateLabel = dateStr ? `Date: ${dateStr}` : 'Date:';
        const cells = [
            cellStr('A5', `Product Name:- ${productName}`, 7),
            cellEmpty('B5', 8),
            cellStr('C5', `Order\nReference : ${buyerName || ''}`, 8),
            cellEmpty('D5', 8),
            cellStr('E5', 'No.Of Batch', 8),
            cellNum('F5', parseFloat(safeBase.toFixed(4)), 8),
            cellNum('G5', parseFloat(safeTarget.toFixed(4)), 8),
            cellStr('H5', 'Issue Slip No: ', 10),
            cellStr('I5', issueSlipNo || '', 10),
            cellStr('J5', dateLabel, 9)
        ];
        rowsXml.push(`<row r="5" ht="31.5" customHeight="1">${cells.join('')}</row>`);
        merges.push('A5:B5', 'C5:D5');
    }

    // Row 6: B.NO. - (A6:J6)
    {
        const bText = batchNo ? `B.NO. - ${batchNo}` : 'B.NO. - ';
        const cells = [cellStr('A6', bText, 11)];
        for (let c = 2; c <= 9; c++) cells.push(cellEmpty(`${colLetter(c)}6`, 10));
        cells.push(cellEmpty('J6', 9));
        rowsXml.push(`<row r="6" ht="18" customHeight="1">${cells.join('')}</row>`);
        merges.push('A6:J6');
    }

    // Row 7: Column Headers
    {
        const cells = [
            cellStr('A7', 'S. No.', 12),
            cellStr('B7', 'Material Description', 13),
            cellStr('C7', 'GRN No.', 13),
            cellStr('D7', 'Batch Code', 13),
            cellStr('E7', 'Best Before', 13),
            cellStr('F7', 'Required Quantity  ', 13),
            cellStr('G7', 'Required Quantity  ', 13),
            cellStr('H7', 'Unit', 13),
            cellStr('I7', 'Issued Qty', 13),
            cellStr('J7', 'Remark', 14)
        ];
        rowsXml.push(`<row r="7" ht="37.5" customHeight="1">${cells.join('')}</row>`);
    }

    // Ingredient rows starting at Row 8
    let rowIdx = 8;
    ingredients.forEach((ing, idx) => {
        const baseGross = parseFloat((Number(ing.storeBaseGrossKg) || 0).toFixed(4));
        const scaledGross = parseFloat((baseGross * ratio).toFixed(4));
        const unit = ing.unit || 'kg';
        const cells = [
            cellNum(`A${rowIdx}`, idx + 1, 15),
            cellStr(`B${rowIdx}`, ing.materialName || '', 16),
            cellEmpty(`C${rowIdx}`, 17),
            cellEmpty(`D${rowIdx}`, 17),
            cellEmpty(`E${rowIdx}`, 17),
            cellNum(`F${rowIdx}`, baseGross, 18),
            cellFormula(`G${rowIdx}`, `F${rowIdx}/$F$5*$G$5`, scaledGross, 19),
            cellStr(`H${rowIdx}`, unit, 20),
            cellEmpty(`I${rowIdx}`, 17),
            cellEmpty(`J${rowIdx}`, 21)
        ];
        rowsXml.push(`<row r="${rowIdx}" ht="21" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    });

    // 1 blank grid row after ingredients (matches template Row 22)
    {
        const cells = [
            cellEmpty(`A${rowIdx}`, 15),
            cellEmpty(`B${rowIdx}`, 16),
            cellEmpty(`C${rowIdx}`, 17),
            cellEmpty(`D${rowIdx}`, 17),
            cellEmpty(`E${rowIdx}`, 17),
            cellEmpty(`F${rowIdx}`, 18),
            cellEmpty(`G${rowIdx}`, 19),
            cellEmpty(`H${rowIdx}`, 20),
            cellEmpty(`I${rowIdx}`, 17),
            cellEmpty(`J${rowIdx}`, 21)
        ];
        rowsXml.push(`<row r="${rowIdx}" ht="18.75" customHeight="1">${cells.join('')}</row>`);
        rowIdx++;
    }

    // Signature block: 3 rows merged vertically (sigStart .. sigStart + 2)
    const sigStart = rowIdx;
    const sigEnd = rowIdx + 2;
    merges.push(
        `A${sigStart}:A${sigEnd}`,
        `B${sigStart}:C${sigEnd}`,
        `D${sigStart}:G${sigEnd}`,
        `H${sigStart}:J${sigEnd}`
    );

    // Top row of signature block
    {
        const r = sigStart;
        const cells = [
            cellEmpty(`A${r}`, 5),
            cellStr(`B${r}`, 'Required by:                   ', 22),
            cellEmpty(`C${r}`, 22),
            cellStr(`D${r}`, ' Issued By:', 22),
            cellEmpty(`E${r}`, 22),
            cellEmpty(`F${r}`, 22),
            cellEmpty(`G${r}`, 22),
            cellStr(`H${r}`, 'Received By:', 22),
            cellEmpty(`I${r}`, 22),
            cellEmpty(`J${r}`, 6)
        ];
        rowsXml.push(`<row r="${r}" ht="16" customHeight="1">${cells.join('')}</row>`);
    }
    // Middle row of signature block
    {
        const r = sigStart + 1;
        const cells = [cellEmpty(`A${r}`, 5)];
        for (let c = 2; c <= 9; c++) cells.push(cellEmpty(`${colLetter(c)}${r}`, 17));
        cells.push(cellEmpty(`J${r}`, 6));
        rowsXml.push(`<row r="${r}" ht="16" customHeight="1">${cells.join('')}</row>`);
    }
    // Bottom row of signature block (closes outer box with medium bottom border)
    {
        const r = sigEnd;
        const cells = [cellEmpty(`A${r}`, 23)];
        for (let c = 2; c <= 9; c++) cells.push(cellEmpty(`${colLetter(c)}${r}`, 24));
        cells.push(cellEmpty(`J${r}`, 25));
        rowsXml.push(`<row r="${r}" ht="16" customHeight="1">${cells.join('')}</row>`);
    }

    rowIdx = sigEnd + 3; // 2 spacer rows before footer

    // Document Footer Row (matches template Row 28)
    {
        const r = rowIdx;
        const cells = [
            cellStr(`A${r}`, 'REC-AGPL-STR-02-05', 26),
            cellStr(`C${r}`, 'Issue No: 01', 27),
            cellStr(`G${r}`, 'Revision No.: 00', 27),
            cellStr(`I${r}`, 'Issue Date: 04/10/2022 ', 27)
        ];
        rowsXml.push(`<row r="${r}" ht="18" customHeight="1">${cells.join('')}</row>`);
        merges.push(`A${r}:B${r}`, `C${r}:D${r}`, `G${r}:H${r}`, `I${r}:J${r}`);
    }

    const lastRow = rowIdx;
    const colsXml = `<cols>
    <col min="1" max="1" width="9.18" customWidth="1"/>
    <col min="2" max="2" width="32.27" customWidth="1"/>
    <col min="3" max="3" width="18.45" customWidth="1"/>
    <col min="4" max="4" width="17.82" customWidth="1"/>
    <col min="5" max="5" width="13.73" customWidth="1"/>
    <col min="6" max="6" width="13.5" customWidth="1"/>
    <col min="7" max="7" width="15.0" customWidth="1"/>
    <col min="8" max="8" width="11.54" customWidth="1"/>
    <col min="9" max="9" width="16.18" customWidth="1"/>
    <col min="10" max="10" width="25" customWidth="1"/>
  </cols>`;

    const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A2:J${lastRow}"/>
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  ${colsXml}
  <sheetData>${rowsXml.join('')}</sheetData>
  <mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
  <pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

    return packageWorkbook({
        sheetName: productName || 'Store Slip',
        stylesXml,
        sheetXml
    });
}

module.exports = {
    buildKitchenRequisitionExcel,
    buildStoreSlipExcel
};
