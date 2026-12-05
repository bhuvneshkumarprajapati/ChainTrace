"use strict";
const { isAddress, ZeroAddress } = require("ethers");
const canonicalHash = value => typeof value === "string" && /^0x[0-9a-fA-F]{64}$/.test(value);
function normalizedWallet(value) {
  if (typeof value !== "string") return null;
  const address = value.trim().toLowerCase();
  return isAddress(address) && address !== ZeroAddress ? address : null;
}
function normalizeRegistration(body) {
  const fields = {};
  for (const key of ["productId", "name", "category", "description", "location", "ipfsHash"]) {
    const required = ["productId", "name", "category"].includes(key);
    const input = body?.[key];
    if (input == null && !required) { fields[key] = ""; continue; }
    if (typeof input !== "string" || (required && !input.trim())) return null;
    fields[key] = input.trim();
  }
  fields.productId = fields.productId.toUpperCase();
  return fields;
}
function requireRegistrationSigner(expected, actual) {
  const wallet = normalizedWallet(expected);
  if (!wallet || wallet !== normalizedWallet(actual)) {
    const error = new Error("Manufacturer wallet does not match the configured registration signer");
    error.code = "REGISTRATION_SIGNER_MISMATCH";
    throw error;
  }
  return wallet;
}
function verifyRegistrationState(state, productId, hash, signer) {
  const wallet = normalizedWallet(signer);
  return Boolean(wallet && canonicalHash(hash) && state && state[4] === true &&
    state[0] === productId && state[1] === hash &&
    normalizedWallet(state[2]) === wallet && normalizedWallet(state[3]) === wallet);
}
module.exports = { canonicalHash, normalizedWallet, normalizeRegistration, requireRegistrationSigner, verifyRegistrationState };
