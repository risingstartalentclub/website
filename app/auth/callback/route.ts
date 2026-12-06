import { type NextRequest } from "next/server";
import { completePasswordRecovery } from "@/lib/password-recovery";

export async function GET(request: NextRequest) {
  return completePasswordRecovery(request);
}
