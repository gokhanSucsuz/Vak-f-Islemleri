import mongoose, { Schema, Document } from "mongoose";
import { applyFieldEncryption } from "@/lib/encryption";

export type PetitionReviewStatus = "pending" | "reviewed";
export type PetitionReviewSourceType = "detayli" | "matbu";

export interface IPetitionReview extends Document {
  sourcePetitionId?: mongoose.Types.ObjectId | null;
  petitionType: PetitionReviewSourceType;
  citizenName: string;
  tcNo: string;
  phone?: string;
  neighborhood?: string;
  address?: string;
  subject?: string;
  petitionSummary?: string;
  petitionCreatedAt?: Date;
  petitionCreatedBy?: mongoose.Types.ObjectId | null;
  transferredBy: mongoose.Types.ObjectId;
  transferredAt: Date;
  status: PetitionReviewStatus;
  reviewedBy?: mongoose.Types.ObjectId | null;
  reviewedAt?: Date | null;
  reviewNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PetitionReviewSchema = new Schema<IPetitionReview>(
  {
    sourcePetitionId: {
      type: Schema.Types.ObjectId,
      ref: "Petition",
      default: null,
    },
    petitionType: {
      type: String,
      enum: ["detayli", "matbu"],
      default: "detayli",
      required: true,
      index: true,
    },
    citizenName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    tcNo: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    phone: {
      type: String,
      trim: true,
      default: "",
    },
    neighborhood: {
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
    petitionSummary: {
      type: String,
      trim: true,
      default: "",
    },
    petitionCreatedAt: {
      type: Date,
      default: Date.now,
    },
    petitionCreatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    transferredBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    transferredAt: {
      type: Date,
      default: Date.now,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["pending", "reviewed"],
      default: "pending",
      required: true,
      index: true,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNotes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

// En erken eklenen (en uzun bekleyen) dilekçeler en üstte görünecek şekilde indeksleme
PetitionReviewSchema.index({ status: 1, transferredAt: 1 });
PetitionReviewSchema.index({ transferredAt: 1 });
PetitionReviewSchema.index({ reviewedAt: -1 });

// Aynı dilekçe yalnızca bir kez incelenecekler listesine aktarılabilir
PetitionReviewSchema.index(
  { sourcePetitionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      sourcePetitionId: { $type: "objectId" },
    },
  }
);

applyFieldEncryption(PetitionReviewSchema, {
  stringFields: [
    "citizenName",
    "tcNo",
    "phone",
    "neighborhood",
    "address",
    "subject",
    "petitionSummary",
    "reviewNotes",
  ],
});

if (mongoose.models.PetitionReview) {
  delete mongoose.models.PetitionReview;
}

export default mongoose.model<IPetitionReview>("PetitionReview", PetitionReviewSchema);
