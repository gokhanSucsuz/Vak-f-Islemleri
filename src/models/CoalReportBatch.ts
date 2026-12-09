import mongoose, { Schema, Document } from "mongoose";

export interface ICoalReportBatch extends Document {
  batchNo: number;
  format: "excel" | "pdf";
  petitionIds: mongoose.Types.ObjectId[];
  recordCount: number;
  eligibleCount: number;
  overLimitCount: number;
  povertyThreshold: number;
  filterLabel: string;
  sortBy: string;
  status: "active" | "cancelled";
  createdBy: mongoose.Types.ObjectId;
  cancelledBy?: mongoose.Types.ObjectId | null;
  cancelledAt?: Date | null;
  cancelReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const CoalReportBatchSchema = new Schema<ICoalReportBatch>(
  {
    batchNo: {
      type: Number,
      required: true,
      unique: true,
      index: true,
    },
    format: {
      type: String,
      enum: ["excel", "pdf"],
      required: true,
    },
    petitionIds: [
      {
        type: Schema.Types.ObjectId,
        ref: "Petition",
        required: true,
      },
    ],
    recordCount: {
      type: Number,
      required: true,
      default: 0,
    },
    eligibleCount: {
      type: Number,
      default: 0,
    },
    overLimitCount: {
      type: Number,
      default: 0,
    },
    povertyThreshold: {
      type: Number,
      default: 7368,
    },
    filterLabel: {
      type: String,
      default: "Tüm Raporlanmamışlar",
      trim: true,
    },
    sortBy: {
      type: String,
      default: "per_capita_asc",
    },
    status: {
      type: String,
      enum: ["active", "cancelled"],
      default: "active",
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    cancelledBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelReason: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true }
);

CoalReportBatchSchema.index({ status: 1, batchNo: -1 });
CoalReportBatchSchema.index({ petitionIds: 1, status: 1 });

export const CoalReportBatch =
  mongoose.models.CoalReportBatch ||
  mongoose.model<ICoalReportBatch>("CoalReportBatch", CoalReportBatchSchema);

export interface ICoalReportLock extends Document {
  petitionId: mongoose.Types.ObjectId;
  batchId: mongoose.Types.ObjectId;
  batchNo: number;
  createdAt: Date;
}

const CoalReportLockSchema = new Schema<ICoalReportLock>(
  {
    petitionId: {
      type: Schema.Types.ObjectId,
      ref: "Petition",
      required: true,
      unique: true,
    },
    batchId: {
      type: Schema.Types.ObjectId,
      ref: "CoalReportBatch",
      required: true,
      index: true,
    },
    batchNo: {
      type: Number,
      required: true,
    },
  },
  { timestamps: true }
);

export const CoalReportLock =
  mongoose.models.CoalReportLock ||
  mongoose.model<ICoalReportLock>("CoalReportLock", CoalReportLockSchema);

export default CoalReportBatch;
