const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

function validateGSTIN(gstin) {
  if (!gstin) return { valid: true, normalized: '' };
  const normalized = String(gstin).trim().toUpperCase();
  return {
    valid: GSTIN_REGEX.test(normalized),
    normalized,
    stateCode: GSTIN_REGEX.test(normalized) ? normalized.slice(0, 2) : '',
  };
}

function getStateCodeFromGSTIN(gstin) {
  if (!gstin) return '';
  const norm = String(gstin).trim().toUpperCase();
  return /^[0-9]{2}/.test(norm) ? norm.slice(0, 2) : '';
}

function determineTaxType({ supplierGstin = '', customerGstin = '', supplierStateCode = '', placeOfSupplyCode = '', requestedTaxType = '' }) {
  if (requestedTaxType === 'none') return 'none';
  const supCode = supplierStateCode || getStateCodeFromGSTIN(supplierGstin);
  const posCode = placeOfSupplyCode || getStateCodeFromGSTIN(customerGstin);
  if (supCode && posCode) {
    return supCode === posCode ? 'cgst_sgst' : 'igst';
  }
  return requestedTaxType || 'cgst_sgst';
}

function computeGstTotals({
  items = [],
  taxType = 'cgst_sgst',
  taxInclusive = false,
  discount = 0,
  shipping = 0,
}) {
  let subtotal = 0;
  let totalTax = 0;

  const normalizedItems = items.map((item) => {
    const qty = Math.max(1, Number(item.qty) || 1);
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
    const taxRate = Math.max(0, Number(item.taxRate ?? 18));
    const gross = qty * unitPrice;

    let taxableAmount = gross;
    let itemTax = 0;
    if (taxType !== 'none' && taxRate > 0) {
      if (taxInclusive) {
        taxableAmount = gross / (1 + taxRate / 100);
        itemTax = gross - taxableAmount;
      } else {
        itemTax = (gross * taxRate) / 100;
      }
    }

    subtotal += taxableAmount;
    totalTax += itemTax;

    return {
      product: item.product || null,
      description: item.description || 'Item',
      hsnSac: item.hsnSac || item.hsnCode || '',
      qty,
      unitPrice,
      taxRate,
      taxAmount: Number(itemTax.toFixed(2)),
      total: Number(taxableAmount.toFixed(2)),
    };
  });

  const discountVal = Math.max(0, Number(discount) || 0);
  const shippingVal = Math.max(0, Number(shipping) || 0);
  const discountFactor = subtotal > 0 ? Math.max(0, (subtotal - discountVal) / subtotal) : 1;
  const adjustedTax = totalTax * discountFactor;

  const cgst = taxType === 'cgst_sgst' ? Number((adjustedTax / 2).toFixed(2)) : 0;
  const sgst = taxType === 'cgst_sgst' ? Number((adjustedTax / 2).toFixed(2)) : 0;
  const igst = taxType === 'igst' ? Number(adjustedTax.toFixed(2)) : 0;
  const taxAmount = Number((cgst + sgst + igst).toFixed(2));
  const totalAmount = Math.max(0, Number((subtotal - discountVal + taxAmount + shippingVal).toFixed(2)));

  return {
    normalizedItems,
    subtotal: Number(subtotal.toFixed(2)),
    cgst,
    sgst,
    igst,
    taxAmount,
    discount: Number(discountVal.toFixed(2)),
    shipping: Number(shippingVal.toFixed(2)),
    totalAmount,
  };
}

module.exports = {
  GSTIN_REGEX,
  validateGSTIN,
  getStateCodeFromGSTIN,
  determineTaxType,
  computeGstTotals,
};
