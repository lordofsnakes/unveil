import { NextRequest } from "next/server";
import { presignPrivateGet } from "@/lib/blob";
import { POINTS_PER_UNLOCK } from "@/lib/constants";
import {
  requireCurrentAppUser,
  unauthorizedJson,
  UnauthorizedError,
} from "@/lib/app-user";
import {
  getPostRegion,
  hasUnlockedRegion,
  hasUsedUnlockPaymentProof,
  isUnlockPaymentProofConflict,
  recordRegionUnlock,
} from "@/lib/db/queries";
import {
  getSuiUnlockConfig,
  SUI_TESTNET,
  verifySuiTestnetPayment,
} from "@/lib/sui-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function regionResponse(
  signedUrl: string,
  settlementMs: number,
  paymentTxDigest: string,
  alreadyUnlocked = false,
) {
  return Response.json({
    signedUrl,
    settlementMs,
    paymentTxDigest,
    alreadyUnlocked,
    network: "testnet",
    explorerUrl: `${SUI_TESTNET.explorer}${paymentTxDigest}`,
  });
}

async function findRegion(postId: string, regionId: string) {
  const region = await getPostRegion(regionId);
  return region?.postId === postId ? region : null;
}

export async function GET(req: NextRequest) {
  const postId = req.nextUrl.searchParams.get("postId");
  const regionId = req.nextUrl.searchParams.get("regionId");
  if (!postId || !regionId) {
    return Response.json({ error: "Missing fields" }, { status: 400 });
  }

  const region = await findRegion(postId, regionId);
  if (!region) return Response.json({ error: "Region not found" }, { status: 404 });

  return Response.json({
    ...getSuiUnlockConfig(region.post.unlockPrice),
    network: "testnet",
    faucetUrl: SUI_TESTNET.faucet,
  });
}

export async function POST(req: NextRequest) {
  let body: {
    postId?: string;
    regionId?: string;
    paymentTxDigest?: string;
    walletAddress?: string;
    settlementStartedAt?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const {
    postId,
    regionId,
    paymentTxDigest,
    walletAddress,
    settlementStartedAt,
  } = body;
  if (!postId || !regionId || !paymentTxDigest || !walletAddress) {
    return Response.json({ error: "Missing payment proof" }, { status: 400 });
  }

  let appUser;
  try {
    appUser = await requireCurrentAppUser();
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorizedJson();
    throw error;
  }

  const region = await findRegion(postId, regionId);
  if (!region) return Response.json({ error: "Region not found" }, { status: 404 });
  const price = region.post.unlockPrice;
  if (Number(price) <= 0) {
    return Response.json({ error: "This region does not require payment" }, { status: 400 });
  }

  const settlementMs = settlementStartedAt
    ? Math.max(0, Date.now() - settlementStartedAt)
    : 0;
  if (await hasUnlockedRegion(appUser.id, regionId)) {
    const signedUrl = await presignPrivateGet(region.patchMediaKey, 300);
    return regionResponse(signedUrl, settlementMs, paymentTxDigest, true);
  }

  const config = getSuiUnlockConfig(price);
  if (!config.enabled) {
    return Response.json(
      { error: "Sui testnet checkout is not configured" },
      { status: 503 },
    );
  }
  if (await hasUsedUnlockPaymentProof(paymentTxDigest)) {
    return Response.json(
      { error: "This transaction has already been used" },
      { status: 409 },
    );
  }

  const payment = await verifySuiTestnetPayment({
    digest: paymentTxDigest,
    sender: walletAddress,
    recipient: config.treasuryAddress,
    minimumMist: config.amountMist,
  });
  if (!payment.ok) {
    return Response.json(
      { error: `Sui testnet verification failed: ${payment.reason}` },
      { status: 402 },
    );
  }

  try {
    await recordRegionUnlock(
      appUser.id,
      regionId,
      payment.digest,
      price,
      settlementMs,
      String(POINTS_PER_UNLOCK),
    );
  } catch (error) {
    if (isUnlockPaymentProofConflict(error)) {
      return Response.json(
        { error: "This transaction has already been used" },
        { status: 409 },
      );
    }
    const code = (error as { code?: string })?.code;
    if (code !== "23505" || !(await hasUnlockedRegion(appUser.id, regionId))) {
      throw error;
    }
  }

  const signedUrl = await presignPrivateGet(region.patchMediaKey, 300);
  return regionResponse(signedUrl, settlementMs, payment.digest);
}
