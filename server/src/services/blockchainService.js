
const { ethers } = require("ethers");
const {assertLegacySigningAllowed}=require("./legacySignerPolicy");
const {canonicalHash, requireRegistrationSigner, verifyRegistrationState} = require("./registrationIntegrity");

// ==========================================
// Environment
// ==========================================
const RPC_URL =
  process.env.SEPOLIA_RPC_URL ||
  process.env.BLOCKCHAIN_RPC_URL;

if (!RPC_URL) {
  throw new Error(
    "SEPOLIA_RPC_URL or BLOCKCHAIN_RPC_URL is missing"
  );
}

const CONTRACT_ADDRESS =
  process.env.BLOCKCHAIN_CONTRACT_ADDRESS;



// ==========================================
// Provider
// ==========================================
const provider =
  new ethers.JsonRpcProvider(RPC_URL);

// ==========================================
// Default Wallet
// Account #0 = Manufacturer
// ==========================================
function defaultWallet(){assertLegacySigningAllowed();const key=process.env.BLOCKCHAIN_PRIVATE_KEY;if(!key)throw Error("BLOCKCHAIN_PRIVATE_KEY is missing");return new ethers.Wallet(key,provider);}

// ==========================================
// Contract ABI
// ==========================================
const contractABI = [
  "function registerProduct(string _productId, string _productHash) external",

  "function transferProduct(string _productId, address _newOwner, string _location, string _description) external",

  "function verifyProduct(string _productId, string _productHash) external view returns (bool valid, address manufacturer, address currentOwner)",

  "function getProduct(string _productId) external view returns (string productId, string productHash, address manufacturer, address currentOwner, bool exists, uint256 registeredAt)",

  "function getProductHistory(string _productId) external view returns (tuple(string eventType, address from, address to, string location, string description, uint256 timestamp)[])",

  "function productExists(string _productId) external view returns (bool)",
];

// ==========================================
// Get Contract
// ==========================================
function contractWithRunner(signer = provider) {
  if (!CONTRACT_ADDRESS) {
    throw new Error(
      "BLOCKCHAIN_CONTRACT_ADDRESS is missing"
    );
  }

  return new ethers.Contract(
    CONTRACT_ADDRESS,
    contractABI,
    signer
  );
}

// ==========================================
// Get Wallet For User
// ==========================================
function getWalletForAddress(walletAddress) {
  assertLegacySigningAllowed();
  const address = String(
    walletAddress || ""
  ).trim();

  if (!address) {
    throw new Error(
      "User blockchain wallet address is missing"
    );
  }

  if (!ethers.isAddress(address)) {
    throw new Error(
      `Invalid user blockchain wallet address: ${address}`
    );
  }

  const normalizedAddress =
    address.toLowerCase();

  const privateKeys = [
    process.env.BLOCKCHAIN_PRIVATE_KEY,
    process.env.BLOCKCHAIN_PRIVATE_KEY_1,
    process.env.BLOCKCHAIN_PRIVATE_KEY_2,
    process.env.BLOCKCHAIN_PRIVATE_KEY_3,
    process.env.BLOCKCHAIN_PRIVATE_KEY_4,
  ].filter(Boolean);

  for (const privateKey of privateKeys) {
    const userWallet = new ethers.Wallet(
      privateKey,
      provider
    );

    if (
      userWallet.address.toLowerCase() ===
      normalizedAddress
    ) {
      return userWallet;
    }
  }

  throw new Error(
    `No private key configured for wallet address: ${address}`
  );
}

// ==========================================
// Register Product
// ==========================================
async function registerProductOnBlockchain(
  productId,
  productHash,
  manufacturerWallet
) {
  const normalizedProductId =
    String(productId || "")
      .trim()
      .toUpperCase();

  const normalizedProductHash =
    String(productHash || "").trim();

  if (!normalizedProductId) {
    throw new Error(
      "Product ID is required"
    );
  }

  if (!normalizedProductHash) {
    throw new Error(
      "Product hash is required"
    );
  }

  const wallet = defaultWallet(); // Existing isolation policy remains the first signing boundary.
  requireRegistrationSigner(manufacturerWallet, wallet.address);
  if (!canonicalHash(normalizedProductHash)) throw Error("Invalid canonical product hash");
  const contract = contractWithRunner(wallet);
  if (process.env.SEPOLIA_RPC_URL && (await provider.getNetwork()).chainId !== 11155111n) {
    throw Error("Configured Sepolia RPC returned a different chain");
  }
  if (await provider.getCode(CONTRACT_ADDRESS) === "0x") throw Error("Registration contract code is missing");

  console.log(
    "================================="
  );

  console.log(
    "BLOCKCHAIN PRODUCT REGISTRATION"
  );

  console.log(
    "================================="
  );

  console.log(
    "Product:",
    normalizedProductId
  );

  console.log(
    "Blockchain sender:",
    wallet.address
  );

  const transaction =
    await contract.registerProduct(
      normalizedProductId,
      normalizedProductHash
    );

  console.log(
    "Registration transaction:",
    transaction.hash
  );

  const receipt = await transaction.wait();
  if (!receipt || receipt.status !== 1 || receipt.hash !== transaction.hash ||
      !receipt.to || receipt.to.toLowerCase() !== CONTRACT_ADDRESS.toLowerCase() ||
      !receipt.from || receipt.from.toLowerCase() !== wallet.address.toLowerCase()) {
    throw Error("Registration receipt could not be confirmed");
  }
  const state = await contract.getProduct(normalizedProductId, { blockTag: receipt.blockNumber });
  if (!verifyRegistrationState(state, normalizedProductId, normalizedProductHash, wallet.address)) {
    throw Error("Registration state mismatch; reconciliation required");
  }

  console.log(
    "Registration confirmed in block:",
    receipt.blockNumber
  );

  return {
    transactionHash: receipt.hash,
    blockNumber: receipt.blockNumber,
  };
}

// ==========================================
// Verify Product
// ==========================================
async function verifyProductOnBlockchain(
  productId,
  productHash
) {
  const normalizedProductId =
    String(productId || "")
      .trim()
      .toUpperCase();

  const normalizedProductHash =
    String(productHash || "").trim();

  const contract = contractWithRunner();

  const result =
    await contract.verifyProduct(
      normalizedProductId,
      normalizedProductHash
    );

  return {
    valid: result[0],
    manufacturer: result[1],
    currentOwner: result[2],
  };
}

// ==========================================
// Get Product History From Blockchain
// READ-ONLY: No transaction is sent
// ==========================================
async function getProductHistoryOnBlockchain(
  productId
) {
  const normalizedProductId =
    String(productId || "")
      .trim()
      .toUpperCase();

  if (!normalizedProductId) {
    throw new Error(
      "Product ID is required"
    );
  }

  const contract = contractWithRunner();

  const exists =
    await contract.productExists(
      normalizedProductId
    );

  if (!exists) {
    throw new Error(
      `Product ${normalizedProductId} does not exist on the configured blockchain contract`
    );
  }

  const history =
    await contract.getProductHistory(
      normalizedProductId
    );

  return history.map((event, index) => {
    const timestamp = Number(event.timestamp);

    // Ignore demo or implausibly old Unix timestamps.
    // Jan 1, 2000 is used as a conservative lower bound.
    const timestampISO =
      Number.isFinite(timestamp) &&
      timestamp >= 946684800
        ? new Date(
            timestamp * 1000
          ).toISOString()
        : null;

    return {
      index,
      eventType: event.eventType,
      from: event.from,
      to: event.to,
      location: event.location,
      description: event.description,
      timestamp: event.timestamp.toString(),
      timestampISO,
    };
  });
}

// ==========================================
// Transfer Product
// ==========================================
async function transferProductOnBlockchain(
  productId,
  senderWalletAddress,
  newOwner,
  location,
  description
) {
  // ========================================
  // Normalize values
  // ========================================
  const normalizedProductId =
    String(productId || "")
      .trim()
      .toUpperCase();

  const senderAddress =
    String(senderWalletAddress || "").trim();

  const receiverAddress =
    String(newOwner || "").trim();

  const transferLocation =
    String(location || "").trim();

  const transferDescription =
    String(description || "").trim();

  // ========================================
  // Validate Product ID
  // ========================================
  if (!normalizedProductId) {
    throw new Error(
      "Product ID is required"
    );
  }

  // ========================================
  // Validate Sender
  // ========================================
  if (!senderAddress) {
    throw new Error(
      "Sender wallet address is required"
    );
  }

  if (!ethers.isAddress(senderAddress)) {
    throw new Error(
      `Invalid sender wallet address: ${senderAddress}`
    );
  }

  // ========================================
  // Validate Receiver
  // ========================================
  if (!receiverAddress) {
    throw new Error(
      "Receiver wallet address is required"
    );
  }

  if (!ethers.isAddress(receiverAddress)) {
    throw new Error(
      `Invalid receiver wallet address: ${receiverAddress}`
    );
  }

  // ========================================
  // Get Sender Wallet
  // ========================================
  const senderWallet =
    getWalletForAddress(
      senderAddress
    );

  // ========================================
  // Safety Check
  // ========================================
  if (
    senderWallet.address.toLowerCase() !==
    senderAddress.toLowerCase()
  ) {
    throw new Error(
      "Sender wallet does not match configured wallet"
    );
  }

  // ========================================
  // Connect Contract With Sender
  // ========================================
  const contract =
    contractWithRunner(senderWallet);

  // ========================================
  // Logs
  // ========================================
  console.log(
    "================================="
  );

  console.log(
    "BLOCKCHAIN PRODUCT TRANSFER"
  );

  console.log(
    "================================="
  );

  console.log(
    "Product:",
    normalizedProductId
  );

  console.log(
    "Blockchain sender:",
    senderWallet.address
  );

  console.log(
    "Blockchain receiver:",
    receiverAddress
  );

  console.log(
    "Location:",
    transferLocation
  );

  console.log(
    "Description:",
    transferDescription
  );

  // ========================================
  // Send Blockchain Transaction
  // ========================================
  const transaction =
    await contract.transferProduct(
      normalizedProductId,
      receiverAddress,
      transferLocation,
      transferDescription
    );

  console.log(
    "Transfer transaction:",
    transaction.hash
  );

  // ========================================
  // Wait For Confirmation
  // ========================================
  const receipt =
    await transaction.wait();

  console.log(
    "Transfer confirmed in block:",
    receipt.blockNumber
  );

  // ========================================
  // Return Result
  // ========================================
  return {
    transactionHash: receipt.hash,

    blockNumber:
      receipt.blockNumber,

    from:
      senderWallet.address,

    to:
      receiverAddress,
  };
}

// ==========================================
// Export
// ==========================================
module.exports = {
  // No signer, provider or mutable contract escapes the service.
  getContract:()=>Object.freeze({productExists:id=>contractWithRunner().productExists(id)}),
  assertLegacyWalletAvailable:address=>{getWalletForAddress(address);return true;},

  registerProductOnBlockchain,

  verifyProductOnBlockchain,

  getProductHistoryOnBlockchain,

  transferProductOnBlockchain,
};
