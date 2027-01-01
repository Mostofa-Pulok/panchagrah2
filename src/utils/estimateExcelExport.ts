import * as XLSX from 'xlsx';
import {
  DEFAULT_TERMS,
  IN_HOUSE_DEFAULT_ADDRESS,
  IN_HOUSE_DEFAULT_SUBJECT,
  IN_HOUSE_TERMS,
  buildEstimatePdfFilename,
  formatBranchPrintLine,
  formatMobilePrintLine,
  type ComputedEstimateTotals,
  type EstimateBranchInfo,
  type EstimateLabourLine,
  type EstimateServiceMode,
  type EstimateSignatory,
  type EstimateVehicleInfo,
} from './estimateEngine';

export interface ExportEstimateExcelParams {
  branch: EstimateBranchInfo;
  vehicle: EstimateVehicleInfo;
  totals: ComputedEstimateTotals;
  labour: EstimateLabourLine[];
  remarks: string;
  signatory: EstimateSignatory;
  serviceMode: EstimateServiceMode;
}

const TOTAL_COLS = 13;

function r2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

function r0(n: number): number {
  return Math.round(Number.isFinite(n) ? n : 0);
}

/**
 * Exports the current Vehicle Repair Estimate to a structured .xlsx file.
 * - Paid Service: 13-column layout matching A4 quotation.
 * - In-house: matches In-house format WITH an extra ITEM CODE column.
 */
export function exportEstimateToExcel(params: ExportEstimateExcelParams): string {
  if (params.serviceMode === 'in_house') {
    return exportInHouseEstimateToExcel(params);
  }
  return exportPaidEstimateToExcel(params);
}

function exportInHouseEstimateToExcel({
  branch,
  vehicle,
  totals,
  labour,
  signatory,
}: ExportEstimateExcelParams): string {
  const COLS = 7; // SL.No | ITEM CODE | PARTS DESCRIPTION | UNIT PRICE | QUANTITY | MRP PRICE | REMARKS, IF ANY
  const rows: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];
  const numericFormatCells: { r: number; c: number; z: string }[] = [];

  const pushMergedRow = (text: string, startCol = 0, endCol = COLS - 1) => {
    const ri = rows.length;
    const row: (string | number)[] = Array(COLS).fill('');
    row[startCol] = text;
    rows.push(row);
    if (endCol > startCol) {
      merges.push({ s: { r: ri, c: startCol }, e: { r: ri, c: endCol } });
    }
    return ri;
  };

  // Letterhead
  pushMergedRow('NITOL MOTORS LTD. (SERVICE)');
  pushMergedRow(branch.addressLine.trim() || '100 Tongi, I/A, Gazipur.');
  rows.push([]);

  // Date (right)
  const dateOnly = (vehicle.printDate || '').trim().split(' ')[0] || '';
  pushMergedRow(`Date: ${dateOnly}`, 5, 6);

  // TO block
  pushMergedRow('TO,');
  pushMergedRow(vehicle.customerName || '');
  pushMergedRow(vehicle.address.trim() || IN_HOUSE_DEFAULT_ADDRESS);
  rows.push([]);

  // Subject
  const subjectText = vehicle.subject?.trim() || IN_HOUSE_DEFAULT_SUBJECT;
  pushMergedRow(`Subject: ${subjectText}`);
  rows.push([]);

  // Vehicle meta 2-column grid
  const rVeh1 = rows.length;
  rows.push([
    `VEH. REG NO: ${vehicle.vehRegNo || ''}`,
    '',
    '',
    `MODEL: ${vehicle.model || ''}`,
    '',
    '',
    '',
  ]);
  merges.push({ s: { r: rVeh1, c: 0 }, e: { r: rVeh1, c: 2 } });
  merges.push({ s: { r: rVeh1, c: 3 }, e: { r: rVeh1, c: 6 } });

  const rVeh2 = rows.length;
  rows.push([
    `RUNNING KM: ${vehicle.runningKm?.trim() || ''}`,
    '',
    '',
    'DELIVERY DATE:',
    '',
    '',
    '',
  ]);
  merges.push({ s: { r: rVeh2, c: 0 }, e: { r: rVeh2, c: 2 } });
  merges.push({ s: { r: rVeh2, c: 3 }, e: { r: rVeh2, c: 6 } });
  rows.push([]);

  // Salutation
  pushMergedRow('Dear Sir,');
  pushMergedRow(
    'As per your recent query, we submit our offer for approximate repair estimate of the above vehicle.'
  );
  rows.push([]);

  // Spare Parts Banner & Header (WITH ITEM CODE column)
  pushMergedRow('ESTIMATE OF SPARE PARTS');
  rows.push([
    'SL.No',
    'ITEM CODE',
    'PARTS DESCRIPTION',
    'UNIT PRICE',
    'QUANTITY',
    'MRP PRICE',
    'REMARKS, IF ANY',
  ]);

  const flatParts = totals.groupedParts.flatMap((g) => g.lines);
  if (flatParts.length === 0) {
    pushMergedRow('No spare parts added.');
  } else {
    flatParts.forEach((line, idx) => {
      const ri = rows.length;
      rows.push([
        idx + 1,
        line.partNo,
        line.description,
        r2(line.priceInclVat),
        r2(line.qty),
        r0(line.amountInclVat),
        '',
      ]);
      numericFormatCells.push(
        { r: ri, c: 3, z: '#,##0.00' },
        { r: ri, c: 4, z: '0.##' },
        { r: ri, c: 5, z: '#,##0' }
      );
    });
  }

  const spareSubTotal = totals.partsInclVat;
  const rSpareSub = rows.length;
  rows.push(['SUB TOTAL (SPARE)', '', '', '', '', r0(spareSubTotal), '']);
  merges.push({ s: { r: rSpareSub, c: 0 }, e: { r: rSpareSub, c: 4 } });
  numericFormatCells.push({ r: rSpareSub, c: 5, z: '#,##0' });

  // Labor Charge Banner
  pushMergedRow('ESTIMATE OF LABOR CHARGE');
  if (labour.length === 0) {
    const ri = rows.length;
    rows.push([1, '', '', 0, 1, 0, '']);
    numericFormatCells.push(
      { r: ri, c: 3, z: '#,##0' },
      { r: ri, c: 4, z: '0.##' },
      { r: ri, c: 5, z: '#,##0' }
    );
  } else {
    labour.forEach((item, idx) => {
      const ri = rows.length;
      rows.push([idx + 1, '', item.description, r0(item.price), 1, r0(item.price), '']);
      numericFormatCells.push(
        { r: ri, c: 3, z: '#,##0' },
        { r: ri, c: 4, z: '0.##' },
        { r: ri, c: 5, z: '#,##0' }
      );
    });
  }

  const laborSubTotal = totals.labourTotal;
  const laborAfterDis = totals.labourAfterDis;
  const effectiveDisPct =
    laborSubTotal > 0 && totals.labourDisAmt > 0
      ? Math.round((totals.labourDisAmt / laborSubTotal) * 100)
      : 0;
  const grandTotal = spareSubTotal + laborAfterDis;

  const rLabSub = rows.length;
  rows.push(['SUB TOTAL (LABOR)', '', '', '', '', r0(laborSubTotal), '']);
  merges.push({ s: { r: rLabSub, c: 0 }, e: { r: rLabSub, c: 4 } });
  numericFormatCells.push({ r: rLabSub, c: 5, z: '#,##0' });

  if (totals.labourDisAmt > 0) {
    const rLabDis = rows.length;
    rows.push([
      `SUB TOTAL (LABOR) - ${effectiveDisPct}% DISCOUNT`,
      '',
      '',
      '',
      '',
      r0(laborAfterDis),
      '',
    ]);
    merges.push({ s: { r: rLabDis, c: 0 }, e: { r: rLabDis, c: 4 } });
    numericFormatCells.push({ r: rLabDis, c: 5, z: '#,##0' });
  }

  const rGrand = rows.length;
  rows.push(['TOTAL ESTIMATED SPARE & LABOR AMOUNT', '', '', '', '', r0(grandTotal), '']);
  merges.push({ s: { r: rGrand, c: 0 }, e: { r: rGrand, c: 4 } });
  numericFormatCells.push({ r: rGrand, c: 5, z: '#,##0' });

  rows.push([]);

  // Terms & Conditions
  pushMergedRow('Terms & Conditions:');
  for (const term of IN_HOUSE_TERMS) {
    pushMergedRow(term);
  }
  rows.push([]);
  pushMergedRow('Best Regards');
  if (signatory.name.trim()) pushMergedRow(`Name: ${signatory.name.trim()}`);
  if (signatory.id.trim()) pushMergedRow(`ID: ${signatory.id.trim()}`);
  if (signatory.desig.trim()) pushMergedRow(`Desig: ${signatory.desig.trim()}`);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 7 },  // SL.No
    { wch: 18 }, // ITEM CODE
    { wch: 42 }, // PARTS DESCRIPTION
    { wch: 14 }, // UNIT PRICE
    { wch: 11 }, // QUANTITY
    { wch: 14 }, // MRP PRICE
    { wch: 18 }, // REMARKS, IF ANY
  ];

  for (const fmt of numericFormatCells) {
    const addr = XLSX.utils.encode_cell({ r: fmt.r, c: fmt.c });
    const cell = ws[addr];
    if (cell && cell.t === 'n') {
      cell.z = fmt.z;
    }
  }

  ws['!pageSetup'] = { orientation: 'portrait', fitToWidth: 1, fitToHeight: 0 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Estimate');

  const baseName = buildEstimatePdfFilename(vehicle.refNo, vehicle.model, vehicle.vehRegNo);
  const fileName = `${baseName || 'Estimate'}-InHouse.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

function exportPaidEstimateToExcel({
  branch,
  vehicle,
  totals,
  labour,
  remarks,
  signatory,
}: ExportEstimateExcelParams): string {
  const rows: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];

  const pushMergedRow = (text: string, startCol = 0, endCol = TOTAL_COLS - 1) => {
    const rowIdx = rows.length;
    const row: (string | number)[] = Array(TOTAL_COLS).fill('');
    row[startCol] = text;
    rows.push(row);
    if (endCol > startCol) {
      merges.push({ s: { r: rowIdx, c: startCol }, e: { r: rowIdx, c: endCol } });
    }
    return rowIdx;
  };

  // Letterhead
  pushMergedRow(branch.companyTitle || 'Nitol Motors Limited(Service)');
  pushMergedRow(formatBranchPrintLine(branch.branchLine));
  pushMergedRow(branch.addressLine.trim() || 'Singpara, Panchagar Sadar, Panchagar');
  pushMergedRow(formatMobilePrintLine(branch.mobileLine));
  rows.push([]);

  // Ref No & Print Date
  const refRowIdx = rows.length;
  const refRow: (string | number)[] = Array(TOTAL_COLS).fill('');
  refRow[0] = `Ref: ${vehicle.refNo || ''}`;
  refRow[9] = `Print Date: ${vehicle.printDate || ''}`;
  rows.push(refRow);
  merges.push({ s: { r: refRowIdx, c: 0 }, e: { r: refRowIdx, c: 8 } });
  merges.push({ s: { r: refRowIdx, c: 9 }, e: { r: refRowIdx, c: 12 } });

  const defaultSubject = vehicle.vehRegNo.trim()
    ? `Estimated cost of vehicle repair works ${vehicle.vehRegNo.trim()}`
    : 'Estimated cost of vehicle repair works';
  const subjectText = vehicle.subject?.trim() || defaultSubject;

  pushMergedRow('To,');
  pushMergedRow(`Customer: ${vehicle.customerName || ''}`);
  pushMergedRow(`Address: ${vehicle.address || ''}`);
  pushMergedRow(`Subject: ${subjectText}`);
  pushMergedRow(`Chassis No: ${vehicle.chassisNo || ''}`);
  pushMergedRow(`Model: ${vehicle.model || ''}`);
  pushMergedRow('Service Type: Paid Service');
  rows.push([]);

  pushMergedRow('Dear Sir,');
  pushMergedRow(
    'As Per your requirement we have prepared below the estimated cost of vehicle repair works.'
  );
  pushMergedRow('Estimate Details');
  rows.push([]);

  // Section A: Spare Parts Details
  pushMergedRow('A. Spare Parts Details');
  rows.push([
    'SL',
    'Part No',
    'Description',
    'Unit Type',
    'Offer Status',
    'Qty',
    'Per Unit Price W/O VAT',
    'Total Price W/O VAT',
    'Dis (%)',
    'Total Dis Amt',
    'Total Price After Dis.',
    'Total VAT',
    'Amount (Including VAT)',
  ]);

  const numericFormatCells: { r: number; c: number; z: string }[] = [];

  if (totals.groupedParts.length === 0) {
    pushMergedRow('No spare parts added.');
  } else {
    for (const group of totals.groupedParts) {
      pushMergedRow(group.groupName);

      for (const line of group.lines) {
        const ri = rows.length;
        rows.push([
          line.sl,
          line.partNo,
          line.description,
          line.unitType,
          line.offerStatus,
          r2(line.qty),
          r0(line.unitPriceWoVat),
          r0(line.totalPriceWoVat),
          r2(line.discountPct),
          r2(line.totalDisAmt),
          r2(line.totalPriceAfterDis),
          r0(line.totalVat),
          r2(line.amountInclVat),
        ]);
        numericFormatCells.push(
          { r: ri, c: 5, z: '0.##' },
          { r: ri, c: 6, z: '#,##0' },
          { r: ri, c: 7, z: '#,##0' },
          { r: ri, c: 8, z: '0.##' },
          { r: ri, c: 9, z: '#,##0.##' },
          { r: ri, c: 10, z: '#,##0.00' },
          { r: ri, c: 11, z: '#,##0' },
          { r: ri, c: 12, z: '#,##0.00' }
        );
      }

      const subRowIdx = rows.length;
      rows.push([
        `Sub Total (${group.groupName})`,
        '',
        '',
        '',
        '',
        r2(group.qty),
        '',
        r0(group.totalPriceWoVat),
        '',
        r2(group.totalDisAmt),
        r2(group.totalPriceAfterDis),
        r0(group.totalVat),
        r2(group.amountInclVat),
      ]);
      merges.push({ s: { r: subRowIdx, c: 0 }, e: { r: subRowIdx, c: 4 } });
      numericFormatCells.push(
        { r: subRowIdx, c: 5, z: '0.##' },
        { r: subRowIdx, c: 7, z: '#,##0' },
        { r: subRowIdx, c: 9, z: '#,##0.##' },
        { r: subRowIdx, c: 10, z: '#,##0.00' },
        { r: subRowIdx, c: 11, z: '#,##0' },
        { r: subRowIdx, c: 12, z: '#,##0.00' }
      );
    }
  }

  // Parts Grand Total
  const partsTotalRowIdx = rows.length;
  rows.push([
    'Parts Total',
    '',
    '',
    '',
    '',
    r2(totals.totalPartsQty),
    '',
    r0(totals.partsWoVat),
    '',
    r2(totals.partsDisAmt),
    r2(totals.partsAfterDis),
    r0(totals.partsVat),
    r2(totals.partsInclVat),
  ]);
  merges.push({ s: { r: partsTotalRowIdx, c: 0 }, e: { r: partsTotalRowIdx, c: 4 } });
  numericFormatCells.push(
    { r: partsTotalRowIdx, c: 5, z: '0.##' },
    { r: partsTotalRowIdx, c: 7, z: '#,##0' },
    { r: partsTotalRowIdx, c: 9, z: '#,##0.##' },
    { r: partsTotalRowIdx, c: 10, z: '#,##0.00' },
    { r: partsTotalRowIdx, c: 11, z: '#,##0' },
    { r: partsTotalRowIdx, c: 12, z: '#,##0.00' }
  );

  rows.push([]);

  // Section B: Labour Charge Details
  pushMergedRow('B. Labour Charge Details');
  const labHeaderIdx = rows.length;
  const labHeader: (string | number)[] = Array(TOTAL_COLS).fill('');
  labHeader[0] = 'SL';
  labHeader[1] = 'Job Description';
  labHeader[9] = 'Price';
  labHeader[10] = 'Dis (%)';
  labHeader[11] = 'Total Price After Dis.';
  rows.push(labHeader);
  merges.push({ s: { r: labHeaderIdx, c: 1 }, e: { r: labHeaderIdx, c: 8 } });
  merges.push({ s: { r: labHeaderIdx, c: 11 }, e: { r: labHeaderIdx, c: 12 } });

  if (labour.length === 0) {
    const emptyLabIdx = rows.length;
    const emptyLab: (string | number)[] = Array(TOTAL_COLS).fill('');
    emptyLab[0] = 1;
    emptyLab[1] = '';
    emptyLab[9] = 0;
    emptyLab[10] = 0;
    emptyLab[11] = 0;
    rows.push(emptyLab);
    merges.push({ s: { r: emptyLabIdx, c: 1 }, e: { r: emptyLabIdx, c: 8 } });
    merges.push({ s: { r: emptyLabIdx, c: 11 }, e: { r: emptyLabIdx, c: 12 } });
  } else {
    labour.forEach((item, idx) => {
      const disPct =
        Number.isFinite(item.discountPct) && (item.discountPct ?? 0) > 0
          ? Math.min(100, item.discountPct ?? 0)
          : 0;
      const priceAfterDis = item.price * (1 - disPct / 100);
      const ri = rows.length;
      const row: (string | number)[] = Array(TOTAL_COLS).fill('');
      row[0] = idx + 1;
      row[1] = item.description;
      row[9] = r0(item.price);
      row[10] = r2(disPct);
      row[11] = r0(priceAfterDis);
      rows.push(row);
      merges.push({ s: { r: ri, c: 1 }, e: { r: ri, c: 8 } });
      merges.push({ s: { r: ri, c: 11 }, e: { r: ri, c: 12 } });
      numericFormatCells.push(
        { r: ri, c: 9, z: '#,##0' },
        { r: ri, c: 10, z: '0.##' },
        { r: ri, c: 11, z: '#,##0' }
      );
    });
  }

  const pushLabourSummaryRow = (label: string, priceVal: number | '', afterVal: number) => {
    const ri = rows.length;
    const row: (string | number)[] = Array(TOTAL_COLS).fill('');
    row[0] = label;
    row[9] = priceVal;
    row[11] = afterVal;
    rows.push(row);
    merges.push({ s: { r: ri, c: 0 }, e: { r: ri, c: 8 } });
    merges.push({ s: { r: ri, c: 11 }, e: { r: ri, c: 12 } });
    if (typeof priceVal === 'number') {
      numericFormatCells.push({ r: ri, c: 9, z: '#,##0' });
    }
    numericFormatCells.push({ r: ri, c: 11, z: '#,##0' });
  };

  pushLabourSummaryRow('Total', r0(totals.labourTotal), r0(totals.labourAfterDis));
  if (totals.labourDisAmt > 0) {
    pushLabourSummaryRow('Labour Discount', '', -r0(totals.labourDisAmt));
  }
  pushLabourSummaryRow('Labour VAT 10%', '', r0(totals.labourVat));
  pushLabourSummaryRow('Grand Total (A+B)', '', r0(totals.finalQuotationAmt));

  rows.push([]);

  // Bottom Summary
  pushMergedRow(`In-Word: ${totals.inWords}`);
  pushMergedRow(`Remarks: ${remarks.trim()}`);
  rows.push([]);

  const pushAmountSummary = (label: string, value: number) => {
    const ri = rows.length;
    const row: (string | number)[] = Array(TOTAL_COLS).fill('');
    row[0] = label;
    row[4] = r0(value);
    rows.push(row);
    merges.push({ s: { r: ri, c: 0 }, e: { r: ri, c: 3 } });
    merges.push({ s: { r: ri, c: 4 }, e: { r: ri, c: 5 } });
    numericFormatCells.push({ r: ri, c: 4, z: '#,##0' });
  };

  pushAmountSummary('Total Quotation W/O VAT Amt (Parts, Labour, Lub)', totals.grandTotalWoVat);
  pushAmountSummary('Total Discount (Parts, Labour, Lub)', totals.grandTotalDiscount);
  pushAmountSummary('Parts VAT', totals.partsVat);
  pushAmountSummary('Labour VAT (10%)', totals.labourVat);
  pushAmountSummary('Final Quotation Amt', totals.finalQuotationAmt);

  rows.push([]);

  // Terms & Conditions + Signatory
  pushMergedRow('Terms & Conditions');
  for (const term of DEFAULT_TERMS) {
    pushMergedRow(term);
  }
  rows.push([]);
  pushMergedRow('Best Regards');
  pushMergedRow(`Name: ${signatory.name.trim()}`);
  pushMergedRow(`ID: ${signatory.id.trim()}`);
  pushMergedRow(`Desig: ${signatory.desig.trim()}`);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 5 },  // SL
    { wch: 16 }, // Part No
    { wch: 36 }, // Description
    { wch: 9 },  // Unit Type
    { wch: 11 }, // Offer Status
    { wch: 7 },  // Qty
    { wch: 15 }, // Unit W/O VAT
    { wch: 15 }, // Total W/O VAT
    { wch: 8 },  // Dis %
    { wch: 13 }, // Total Dis Amt
    { wch: 15 }, // Total After Dis
    { wch: 12 }, // Total VAT
    { wch: 16 }, // Amount Incl VAT
  ];

  // Apply numeric formats so Excel displays clean comma-separated values
  for (const fmt of numericFormatCells) {
    const addr = XLSX.utils.encode_cell({ r: fmt.r, c: fmt.c });
    const cell = ws[addr];
    if (cell && cell.t === 'n') {
      cell.z = fmt.z;
    }
  }

  ws['!pageSetup'] = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Estimate');

  const baseName = buildEstimatePdfFilename(vehicle.refNo, vehicle.model, vehicle.vehRegNo);
  const fileName = `${baseName || 'Estimate'}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
