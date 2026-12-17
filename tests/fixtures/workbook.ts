import ExcelJS from 'exceljs';

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

/**
 * A tiny workbook with the same layout as the "Budget 2026" template (header row 70, rows 71+,
 * columns B/D/H/L/M/Q), plus the odd cases found in the real file.
 */
export function makeWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();

  // ----- Data: group in B, subcategories from D across
  const data = wb.addWorksheet('Data');
  data.getCell('B5').value = 'Income'; data.getCell('D5').value = 'Bonus'; data.getCell('E5').value = 'Paycheck 1';
  data.getCell('B6').value = 'Expenses'; data.getCell('D6').value = 'Groceries'; data.getCell('E6').value = 'Gas'; data.getCell('F6').value = 'Amazon';
  data.getCell('B7').value = 'Bills'; data.getCell('D7').value = 'Rent'; data.getCell('E7').value = 'Spotify'; data.getCell('F7').value = 'Gym';
  data.getCell('B8').value = 'Savings'; data.getCell('D8').value = 'Emergency'; data.getCell('E8').value = 'Ahorros ';
  data.getCell('B9').value = 'Investments';
  data.getCell('B10').value = 'Debts';
  data.getCell('D9').value = { formula: 'Setup!AJ8' } as ExcelJS.CellFormulaValue; // formula with no result = empty

  // ----- Setup
  const setup = wb.addWorksheet('Setup');
  setup.getCell('B18').value = 2026;
  ['Cash', 'Quicksilver', 'BofA Credito', 'Chase Credito', 'Debito BofA', 'Debito Capital One', 'Debito Chase', 'Amex'].forEach((n, i) => {
    setup.getCell(18 + i, 7).value = n;
  });
  // bills
  setup.getCell('B31').value = 'BILLS'; setup.getCell('D31').value = 'BILLING CYCLE'; setup.getCell('F31').value = 'DUE'; setup.getCell('H31').value = 'BILL AMOUNT';
  setup.getCell('B32').value = 'Rent'; setup.getCell('D32').value = 'Monthly'; setup.getCell('F32').value = 30; setup.getCell('H32').value = '$'; setup.getCell('I32').value = 1154;
  setup.getCell('B33').value = 'Spotify'; setup.getCell('D33').value = 'Monthly'; setup.getCell('F33').value = 21; setup.getCell('I33').value = 10;
  setup.getCell('B34').value = 'Gym'; setup.getCell('D34').value = 'Monthly'; setup.getCell('F34').value = 1;
  setup.getCell('B35').value = { sharedFormula: 'B32' } as unknown as ExcelJS.CellValue; // empty template row
  // debts and goals
  setup.getCell('B55').value = 'DEBTS'; setup.getCell('D55').value = 'BALANCE'; setup.getCell('F55').value = 'DUE'; setup.getCell('H55').value = 'MIN PAYMENT'; setup.getCell('L55').value = 'INTEREST'; setup.getCell('P55').value = 'NOTES';
  setup.getCell('W55').value = 'SAVINGS'; setup.getCell('AC55').value = 'GOAL'; setup.getCell('AG55').value = 'STARTING'; setup.getCell('AK55').value = 'MONTHLY'; setup.getCell('AO55').value = 'NOTES';
  setup.getCell('B56').value = 'Car loan'; setup.getCell('D56').value = 5000; setup.getCell('F56').value = 12; setup.getCell('H56').value = 150; setup.getCell('L56').value = '5%'; setup.getCell('P56').value = 'Honda';
  setup.getCell('W56').value = 'Emergency'; setup.getCell('AC56').value = 10000; setup.getCell('AH56').value = 6957.36; setup.getCell('AK56').value = 300;
  setup.getCell('W57').value = 'Ahorros ';

  // ----- Month tabs
  const jan = wb.addWorksheet('JAN');
  const row = (ws: ExcelJS.Worksheet, r: number, v: { date?: Date | string | null; grp?: string | null; sub?: string | null; amt?: number | string | null; desc?: string | null; acct?: string | null }) => {
    if (v.date !== undefined) ws.getCell(r, 2).value = v.date;
    if (v.grp != null) ws.getCell(r, 4).value = v.grp;
    if (v.sub != null) ws.getCell(r, 8).value = v.sub;
    if (v.amt != null) ws.getCell(r, 12).value = v.amt;
    if (v.desc != null) ws.getCell(r, 13).value = v.desc;
    if (v.acct != null) ws.getCell(r, 17).value = v.acct;
  };
  jan.getCell('B70').value = 'DATE'; jan.getCell('D70').value = 'CATEGORY';
  row(jan, 71, { date: utc(2026, 1, 2), grp: 'Income', sub: 'Paycheck 1', amt: 885.42, desc: 'Paycheck' });
  row(jan, 72, { date: utc(2026, 1, 3), grp: 'Expenses', sub: 'Groceries', amt: 48.17, desc: "Trader Joe's", acct: 'Chase Credito' });
  row(jan, 73, { date: utc(2026, 1, 3), grp: 'Expenses', sub: 'Groceries', amt: 48.17, desc: "Trader Joe's", acct: 'Chase Credito' }); // a real second purchase
  row(jan, 74, { amt: 189.37 });                                                 // no date, no category
  row(jan, 75, { date: utc(2026, 1, 10), amt: 10, desc: 'WGU' });                // not categorized yet
  row(jan, 76, { date: utc(2026, 2, 1), grp: 'Expenses', sub: 'Gas', amt: 3.93, desc: 'cava ' }); // dated February on the JAN tab
  row(jan, 77, { date: utc(2026, 1, 20), grp: 'Bills', amt: 68.74, desc: 'TXU' }); // Bills with no subcategory
  jan.getCell('B78').value = { formula: 'A1' } as ExcelJS.CellFormulaValue;      // leftover formula, no data
  row(jan, 79, { date: utc(2026, 1, 25), grp: 'Expenses', sub: 'Mystery', amt: -18.99, desc: 'Refund' }); // sub not in the list
  row(jan, 80, { date: utc(2026, 1, 26), grp: 'Savings', sub: 'Ahorros', amt: 100, desc: 'Transfer' }); // sub missing its trailing space
  // planned amounts (names are sometimes formulas with cached results)
  jan.getCell('I21').value = 'Paycheck 1'; jan.getCell('L21').value = 2000;
  jan.getCell('P21').value = 'Groceries'; jan.getCell('R21').value = 400;
  jan.getCell('P22').value = { formula: 'Setup!R9', result: 'Gas' } as ExcelJS.CellFormulaValue; jan.getCell('R22').value = 150;
  jan.getCell('W21').value = 'Rent'; jan.getCell('AA21').value = 1154;
  jan.getCell('I46').value = 'Emergency'; jan.getCell('L46').value = 300;

  const feb = wb.addWorksheet('FEB');
  row(feb, 71, { date: utc(2026, 2, 5), grp: 'Expenses', sub: 'Gas', amt: 41.2, desc: 'Shell', acct: 'Amex' });

  return wb;
}
