import mongoose, { Schema, Document } from "mongoose";
import { applyFieldEncryption } from "@/lib/encryption";

export type CimerStatus = "in_review" | "completed";

export interface ICimerApplication extends Document {
  applicationNo: string;
  applicationNumbers?: string[];
  applicationNoKey?: string;
  applicationNoKeys?: string[];
  applicationDate: Date;
  applicantName: string;
  tcNo: string;
  phone: string;
  address: string;
  subject: string;
  notes: string;
  status: CimerStatus;
  hasConfidentialityOrder?: boolean;
  firstResponseEntered: boolean;
  firstResponseDate?: Date | null;
  firstResponseNote: string;
  firstResponseBy?: mongoose.Types.ObjectId | null;
  completedAt?: Date | null;
  completedBy?: mongoose.Types.ObjectId | null;
  resultSummary: string;
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const CimerApplicationSchema = new Schema<ICimerApplication>(
  {
    applicationNo: {
      type: String,
      required: true,
      trim: true,
    },
    applicationNumbers: {
      type: Schema.Types.Mixed,
      default: [],
    },
    applicationNoKey: {
      type: String,
    },
    applicationNoKeys: {
      type: [String],
      default: [],
    },
    applicationDate: {
      type: Date,
      required: true,
      default: Date.now,
      index: true,
    },
    applicantName: {
      type: String,
      required: true,
      trim: true,
    },
    tcNo: {
      type: String,
      trim: true,
      default: "",
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    address: {
      type: String,
      trim: true,
      default: "",
    },
    subject: {
      type: String,
      trim: true,
      default: "",
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
    status: {
      type: String,
      enum: ["in_review", "completed"],
      default: "in_review",
      required: true,
      index: true,
    },
    hasConfidentialityOrder: {
      type: Boolean,
      default: false,
      index: true,
    },
    firstResponseEntered: {
      type: Boolean,
      default: false,
      index: true,
    },
    firstResponseDate: {
      type: Date,
      default: null,
    },
    firstResponseNote: {
      type: String,
      trim: true,
      default: "",
    },
    firstResponseBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    completedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    resultSummary: {
      type: String,
      trim: true,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

CimerApplicationSchema.index({ status: 1, applicationDate: 1 });
CimerApplicationSchema.index({ completedAt: -1 });
CimerApplicationSchema.index({ applicationNoKeys: 1 });
CimerApplicationSchema.index(
  { applicationNoKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      applicationNoKey: { $type: "string" },
    },
  }
);

applyFieldEncryption(CimerApplicationSchema, {
  stringFields: [
    "applicationNo",
    "applicantName",
    "tcNo",
    "phone",
    "address",
    "subject",
    "notes",
    "firstResponseNote",
    "resultSummary",
  ],
  jsonFields: ["applicationNumbers"],
});

if (mongoose.models.CimerApplication) {
  const existingAppNoKey = mongoose.models.CimerApplication.schema.path("applicationNoKey");
  const existingAppNumbers = mongoose.models.CimerApplication.schema.path("applicationNumbers");
  const existingAppNoKeys = mongoose.models.CimerApplication.schema.path("applicationNoKeys");
  const existingFirstResp = mongoose.models.CimerApplication.schema.path("firstResponseEntered");
  const existingConfidential = mongoose.models.CimerApplication.schema.path("hasConfidentialityOrder");
  if (
    !existingAppNoKey ||
    !existingAppNumbers ||
    !existingAppNoKeys ||
    !existingFirstResp ||
    !existingConfidential
  ) {
    delete mongoose.models.CimerApplication;
  }
}

export default mongoose.models.CimerApplication ||
  mongoose.model<ICimerApplication>("CimerApplication", CimerApplicationSchema);
