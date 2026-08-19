import { NextRequest } from "next/server";
import { presignPrivateGet } from "@/lib/blob";
import { POINTS_PER_UNLOCK } from "@/lib/constants";
import {
  requireCurrentAppUser,
  unauthorizedJson,
  UnauthorizedError,
} from "@/lib/app-user";
import {
  getPost,
  hasUnlocked,
  hasUsedUnlockPaymentProof,
  isUnlockPaymentProofConflict,
  recordUnlock,
} from "@/lib/db/queries";
import {
  getSuiUnlockConfig,
  SUI_TESTNET,
  verifySuiTestnetPayment,
} from "@/lib/sui-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unlockResponse(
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

export async function GET(req: NextRequest) {
  const postId = req.nextUrl.searchParams.get("postId");
  if (!postId) {
    return Response.json({ error: "Missing postId" }, { status: 400 });
  }

  const post = await getPost(postId);
  if (!post) return Response.json({ error: "Post not found" }, { status: 404 });

  const config = getSuiUnlockConfig(post.unlockPrice);
  return Response.json({
    ...config,
    network: "testnet",
    faucetUrl: SUI_TESTNET.faucet,
  });
}

export async function POST(req: NextRequest) {
  let body: {
    postId?: string;
    paymentTxDigest?: string;
    walletAddress?: string;
    settlementStartedAt?: number;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { postId, paymentTxDigest, walletAddress, settlementStartedAt } = body;
  if (!postId || !paymentTxDigest || !walletAddress) {
    return Response.json({ error: "Missing payment proof" }, { status: 400 });
  }

  let appUser;
  try {
    appUser = await requireCurrentAppUser();
  } catch (error) {
    if (error instanceof UnauthorizedError) return unauthorizedJson();
    throw error;
  }

  const post = await getPost(postId);
  if (!post) return Response.json({ error: "Post not found" }, { status: 404 });
  if (Number(post.unlockPrice) <= 0) {
    return Response.json({ error: "This post does not require payment" }, { status: 400 });
  }

  const settlementMs = settlementStartedAt
    ? Math.max(0, Date.now() - settlementStartedAt)
    : 0;
  if (await hasUnlocked(appUser.id, postId)) {
    const signedUrl = await presignPrivateGet(
      post.privateMediaKey,
      post.mediaType === "video" ? 300 : 60,
    );
    return unlockResponse(signedUrl, settlementMs, paymentTxDigest, true);
  }

  const config = getSuiUnlockConfig(post.unlockPrice);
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
    await recordUnlock(
      appUser.id,
      postId,
      payment.digest,
      post.unlockPrice,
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
    if (code !== "23505" || !(await hasUnlocked(appUser.id, postId))) {
      throw error;
    }
  }

  const signedUrl = await presignPrivateGet(
    post.privateMediaKey,
    post.mediaType === "video" ? 300 : 60,
  );
  return unlockResponse(signedUrl, settlementMs, payment.digest);
}
