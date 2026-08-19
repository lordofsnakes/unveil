import { createDAppKit } from "@mysten/dapp-kit-react";
import { SuiGrpcClient } from "@mysten/sui/grpc";

export const SUI_TESTNET_RPC_URL = "https://fullnode.testnet.sui.io:443";

export const suiTestnetClient = new SuiGrpcClient({
  network: "testnet",
  baseUrl: SUI_TESTNET_RPC_URL,
});

export const suiDAppKit = createDAppKit({
  networks: ["testnet"],
  createClient: () => suiTestnetClient,
});

declare module "@mysten/dapp-kit-react" {
  interface Register {
    dAppKit: typeof suiDAppKit;
  }
}
