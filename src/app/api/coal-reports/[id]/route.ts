import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition from "@/models/Petition";
import Log from "@/models/Log";
import { CoalReportBatch, CoalReportLock } from "@/models/CoalReportBatch";
import {
  DEFAULT_POVERTY_THRESHOLD,
  sanitizeCoalDataShared,
  sortCoalDocsShared,
} from "@/lib/coalReporting";
import { formatStaffDisplayName } from "@/lib/staffIdentity";

function isSuperAdminSession(session: any): boolean {
  return Boolean(session?.user && (session.user as any).role === "superadmin");
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }
    if (!isSuperAdminSession(session)) {
      return NextResponse.json(
        { error: "Kömür rapor listelerine yalnızca Süper Admin erişebilir." },
        { status: 403 }
      );
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Geçersiz rapor kimliği" }, { status: 400 });
    }

    await dbConnect();

    const batch: any = await CoalReportBatch.findById(id)
      .populate("createdBy", "name email role")
      .populate("cancelledBy", "name email role")
      .lean();

    if (!batch) {
      return NextResponse.json({ error: "Rapor listesi bulunamadı" }, { status: 404 });
    }

    const rawDocs: any[] = await Petition.find({
      _id: { $in: batch.petitionIds || [] },
    })
      .select("-contentCompressed")
      .populate("createdBy", "name email title")
      .populate("updatedBy", "name email")
      .lean();

    const threshold = Number(batch.povertyThreshold || DEFAULT_POVERTY_THRESHOLD);
    const normalized = rawDocs.map((doc) => ({
      ...doc,
      coalData: sanitizeCoalDataShared(doc.coalData),
    }));
    const sortedRecords = sortCoalDocsShared(
      normalized,
      batch.sortBy || "per_capita_asc",
      threshold
    );

    return NextResponse.json({
      batch: {
        _id: String(batch._id),
        batchNo: Number(batch.batchNo || 1),
        format: batch.format === "pdf" ? "pdf" : "excel",
        recordCount: Number(batch.recordCount || sortedRecords.length),
        eligibleCount: Number(batch.eligibleCount || 0),
        overLimitCount: Number(batch.overLimitCount || 0),
        povertyThreshold: threshold,
        filterLabel: batch.filterLabel || "Tüm Raporlanmamış Kayıtlar",
        status: batch.status === "cancelled" ? "cancelled" : "active",
        createdAt: batch.createdAt,
        createdByName: formatStaffDisplayName(
          batch.createdBy?.name,
          batch.createdBy?.role,
          batch.createdBy?.email,
          "Gökhan SUÇSUZ"
        ),
        cancelledAt: batch.cancelledAt || null,
        cancelledByName: batch.cancelledBy
          ? formatStaffDisplayName(
              batch.cancelledBy?.name,
              batch.cancelledBy?.role,
              batch.cancelledBy?.email,
              "Gökhan SUÇSUZ"
            )
          : null,
      },
      threshold,
      records: sortedRecords,
    });
  } catch (error: any) {
    console.error("CoalReport [id] GET error:", error);
    return NextResponse.json(
      { error: error.message || "Rapor detayı alınamadı" },
      { status: 500 }
    );
  }
}

async function cancelBatchHandler(req: Request, id: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
  }
  if (!isSuperAdminSession(session)) {
    return NextResponse.json(
      { error: "Alınan rapor listesini yalnızca Süper Admin iptal edebilir." },
      { status: 403 }
    );
  }

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Geçersiz rapor kimliği" }, { status: 400 });
  }

  let cancelReason = "";
  try {
    const body = await req.json();
    cancelReason = String(body?.cancelReason || "").trim();
  } catch {
    /* ignore optional body */
  }

  await dbConnect();

  const existing: any = await CoalReportBatch.findById(id).lean();
  if (!existing) {
    return NextResponse.json({ error: "Rapor listesi bulunamadı" }, { status: 404 });
  }

  if (existing.status === "cancelled") {
    return NextResponse.json(
      { error: `Rapor #${existing.batchNo} zaten iptal edilmiş durumdadır.` },
      { status: 400 }
    );
  }

  const userId = (session.user as any).id;
  const now = new Date();

  const [updated] = await Promise.all([
    CoalReportBatch.findByIdAndUpdate(
      id,
      {
        $set: {
          status: "cancelled",
          cancelledBy: userId,
          cancelledAt: now,
          cancelReason:
            cancelReason || "Süper Admin tarafından iptal edildi; kayıtlar tekrar raporlanabilir.",
        },
      },
      { new: true }
    ).lean(),
    CoalReportLock.deleteMany({ batchId: new mongoose.Types.ObjectId(id) }),
  ]);

  await Log.create({
    userId,
    action: "KÖMÜR RAPORU İPTAL EDİLDİ",
    details: `Rapor #${existing.batchNo} (${existing.recordCount || 0} kayıt) iptal edildi. Kayıtlar tekrar raporlanabilir duruma getirildi.`,
  });

  return NextResponse.json({
    success: true,
    batch: updated,
  });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return await cancelBatchHandler(req, id);
  } catch (error: any) {
    console.error("CoalReport [id] PATCH error:", error);
    return NextResponse.json(
      { error: error.message || "Rapor iptal edilemedi" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return await cancelBatchHandler(req, id);
  } catch (error: any) {
    console.error("CoalReport [id] DELETE error:", error);
    return NextResponse.json(
      { error: error.message || "Rapor iptal edilemedi" },
      { status: 500 }
    );
  }
}
