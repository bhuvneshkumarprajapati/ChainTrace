import "dotenv/config";
import pluginEthers from "@nomicfoundation/hardhat-ethers";
import pluginEthersChaiMatchers from "@nomicfoundation/hardhat-ethers-chai-matchers";
import pluginIgnition from "@nomicfoundation/hardhat-ignition";
import pluginIgnitionEthers from "@nomicfoundation/hardhat-ignition-ethers";
import pluginKeystore from "@nomicfoundation/hardhat-keystore";
import pluginMocha from "@nomicfoundation/hardhat-mocha";
import pluginNetworkHelpers from "@nomicfoundation/hardhat-network-helpers";
import pluginVerify from "@nomicfoundation/hardhat-verify";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  // Keep the toolbox's functional plugins without the vulnerable TypeChain dependency.
  plugins: [
    pluginEthers,
    pluginEthersChaiMatchers,
    pluginIgnition,
    pluginIgnitionEthers,
    pluginKeystore,
    pluginMocha,
    pluginNetworkHelpers,
    pluginVerify,
  ],
  solidity: {
    profiles: {
      default: {
        version: "0.8.34",
      },
      production: {
        version: "0.8.34",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
});
