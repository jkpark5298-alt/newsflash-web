import { NextResponse } from "next/server";
import { getExpiredDevices } from "@/lib/push-storage";

export const dynamic = "force-dynamic";

/**
 * 기기 연결 감시용 (cron-job.org가 하루 한 번 부른다).
 * 아이폰 등이 푸시 구독을 만료시켜 명단에서 빠졌는데 아직 다시 연결되지 않았으면 503을 돌려준다.
 * → cron-job.org가 "실패" 메일을 보내서, 앱을 한 번 열어 다시 연결하라고 알려 준다.
 * 기기 종류와 시각만 알려 주고 구독 정보는 내보내지 않는다.
 */
export async function GET() {
  try {
    const expired = await getExpiredDevices();
    if (expired.length) {
      return NextResponse.json(
        {
          ok: false,
          message: "알림 연결이 끊긴 기기가 있습니다. 그 기기에서 NewsFlash 앱을 한 번 열어 주세요.",
          devices: expired,
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json({ ok: true, message: "모든 기기 연결 정상" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.warn("push-health error:", (error as Error)?.message);
    return NextResponse.json({ ok: false, message: "상태를 확인하지 못했습니다." }, { status: 500 });
  }
}
