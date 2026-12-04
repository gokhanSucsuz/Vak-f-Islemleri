import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import SystemSetting from "@/models/SystemSetting";

const DEFAULT_POVERTY_THRESHOLD = 7368;

export async function GET() {
  try {
    await dbConnect();
    const settings = await SystemSetting.find({
      key: { $in: ["googleLoginEnabled", "povertyThreshold"] },
    }).lean();

    const googleSetting = settings.find((s: any) => s.key === "googleLoginEnabled");
    const povertySetting = settings.find((s: any) => s.key === "povertyThreshold");
    const rawThreshold = Number(povertySetting?.value);
    const povertyThreshold =
      Number.isFinite(rawThreshold) && rawThreshold >= 0
        ? rawThreshold
        : DEFAULT_POVERTY_THRESHOLD;

    // Varsayılan olarak googleLoginEnabled kapalı olması istendiği için false dönüyoruz
    return NextResponse.json({
      googleLoginEnabled: googleSetting?.value ?? false,
      povertyThreshold,
    });
  } catch (error) {
    console.error("System settings GET error:", error);
    return NextResponse.json({ error: "Ayarlar alınamadı" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session || (session.user as any).role !== "superadmin") {
      return NextResponse.json({ error: "Yetkisiz işlem" }, { status: 401 });
    }

    const body = await req.json();
    await dbConnect();

    const logDetails: string[] = [];

    if (typeof body.googleLoginEnabled === "boolean") {
      await SystemSetting.findOneAndUpdate(
        { key: "googleLoginEnabled" },
        { value: body.googleLoginEnabled },
        { upsert: true, new: true }
      );
      logDetails.push(`Google Girişi ${body.googleLoginEnabled ? "Aktif" : "Pasif"} yapıldı.`);
    }

    let updatedPovertyThreshold: number | undefined;
    if (body.povertyThreshold !== undefined && body.povertyThreshold !== null) {
      const parsed = Number(
        typeof body.povertyThreshold === "string"
          ? body.povertyThreshold.replace(/\./g, "").replace(",", ".")
          : body.povertyThreshold
      );
      if (!Number.isFinite(parsed) || parsed < 0) {
        return NextResponse.json(
          { error: "Geçerli bir muhtaçlık sınırı tutarı giriniz." },
          { status: 400 }
        );
      }
      updatedPovertyThreshold = Number(parsed.toFixed(2));
      await SystemSetting.findOneAndUpdate(
        { key: "povertyThreshold" },
        { value: updatedPovertyThreshold },
        { upsert: true, new: true }
      );
      logDetails.push(
        `Güncel kişi başı muhtaçlık tutarı ${updatedPovertyThreshold.toLocaleString("tr-TR", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} ₺ olarak belirlendi.`
      );
    }

    if (logDetails.length > 0) {
      try {
        const Log = (await import("@/models/Log")).default;
        await Log.create({
          userId: (session.user as any).id,
          action: "Sistem Ayarı Değiştirildi",
          details: logDetails.join(" "),
        });
      } catch (err) {
        console.error("Log error:", err);
      }
    }

    const currentSettings = await SystemSetting.find({
      key: { $in: ["googleLoginEnabled", "povertyThreshold"] },
    }).lean();
    const googleSetting = currentSettings.find((s: any) => s.key === "googleLoginEnabled");
    const povertySetting = currentSettings.find((s: any) => s.key === "povertyThreshold");
    const finalThreshold = Number(povertySetting?.value);

    return NextResponse.json({
      success: true,
      googleLoginEnabled: googleSetting?.value ?? false,
      povertyThreshold:
        Number.isFinite(finalThreshold) && finalThreshold >= 0
          ? finalThreshold
          : DEFAULT_POVERTY_THRESHOLD,
    });
  } catch (error) {
    return NextResponse.json({ error: "Ayarlar güncellenemedi" }, { status: 500 });
  }
}
