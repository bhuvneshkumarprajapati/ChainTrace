const assert = require("node:assert/strict");
const { generateProductHash } = require("../src/services/productHashService");

const product = {
  productId: "CT-TEST-008",
  name: "Organic Cotton T-Shirt",
  description: "",
  category: "Clothing",
  location: "Greater Noida, India",
  ipfsHash: "",
};

const originalHash = generateProductHash(product);

assert.equal(
  generateProductHash({ ...product }),
  originalHash,
  "Same details must produce the same hash"
);

assert.notEqual(
  generateProductHash({ ...product, name: "Tampered T-Shirt" }),
  originalHash,
  "Changed name must produce a different hash"
);

assert.notEqual(
  generateProductHash({ ...product, category: "Electronics" }),
  originalHash,
  "Changed category must produce a different hash"
);

assert.notEqual(
  generateProductHash({ ...product, location: "Mumbai, India" }),
  originalHash,
  "Changed location must produce a different hash"
);

console.log("PASS: All 4 product hash tests passed.");

const transferred = { ...product, registrationLocation: product.location, location: "Mumbai, India", status: "IN_TRANSIT" };
assert.equal(generateProductHash({ ...transferred, location: transferred.registrationLocation }), originalHash);
assert.notEqual(generateProductHash({ ...transferred, location: transferred.registrationLocation, name: "Tampered" }), originalHash);
console.log("PASS: Transfer location and tampering hash regression checks");

// Production registration integrity regression tests: no network or signing.
const { canonicalHash, normalizedWallet, normalizeRegistration, requireRegistrationSigner, verifyRegistrationState } = require("../src/services/registrationIntegrity");
const wallet = "0x" + "a".repeat(40), other = "0x" + "b".repeat(40), zero = "0x" + "0".repeat(40);
const canonical = normalizeRegistration({ productId: " ct-1 ", name: " Product ", category: " Food ", location: null });
assert.deepEqual(canonical, { productId: "CT-1", name: "Product", category: "Food", description: "", location: "", ipfsHash: "" });
assert.equal(normalizeRegistration({productId:"CT-1",name:" ",category:"Food"}), null);
assert.equal(normalizeRegistration({productId:"CT-1",name:"Product",category:"Food",location:{}}), null);
const hash = generateProductHash(canonical);
assert(canonicalHash(hash));
assert(!canonicalHash("hash_ct_2026_016"));
assert.equal(generateProductHash({...canonical,location:canonical.location}),hash);
assert.equal(normalizedWallet(zero),null);
assert.equal(requireRegistrationSigner(wallet,wallet),wallet);
assert.throws(()=>requireRegistrationSigner(other,wallet),{code:"REGISTRATION_SIGNER_MISMATCH"});
assert.throws(()=>requireRegistrationSigner(zero,wallet),{code:"REGISTRATION_SIGNER_MISMATCH"});
assert(verifyRegistrationState(["CT-1",hash,wallet,wallet,true],"CT-1",hash,wallet));
for (const state of [["CT-1",hash,wallet,wallet,false],["CT-2",hash,wallet,wallet,true],["CT-1","wrong",wallet,wallet,true],["CT-1",hash,other,wallet,true],["CT-1",hash,wallet,zero,true]]) assert(!verifyRegistrationState(state,"CT-1",hash,wallet));
console.log("PASS: canonical registration fields, signer binding and on-chain state validation");
