ALTER TYPE "PropertyType" ADD VALUE 'ARAB_HOUSE';
ALTER TYPE "PropertyType" ADD VALUE 'VILLA';
ALTER TYPE "PropertyType" ADD VALUE 'OFFICE';
ALTER TYPE "PropertyType" ADD VALUE 'WAREHOUSE';
CREATE TABLE "RepairRevision" (
 "id" TEXT PRIMARY KEY, "code" TEXT NOT NULL, "version" INTEGER NOT NULL CHECK ("version">0),
 "actorId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "entry" JSONB NOT NULL, UNIQUE ("code","version")
);
CREATE TABLE "CostEstimate" (
 "id" TEXT PRIMARY KEY, "reportId" TEXT NOT NULL REFERENCES "Report"("id") ON UPDATE CASCADE,
 "version" INTEGER NOT NULL CHECK ("version">0), "actorId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "reason" TEXT NOT NULL,
 "survey" JSONB NOT NULL, "result" JSONB NOT NULL, "approvedBy" TEXT, "approvedAt" TIMESTAMP(3),
 "stale" BOOLEAN NOT NULL DEFAULT false, UNIQUE ("reportId","version")
);
CREATE TABLE "AidAllocation" (
 "aidId" TEXT PRIMARY KEY REFERENCES "AidDistribution"("id") ON UPDATE CASCADE,
 "actorId" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL, "details" JSONB NOT NULL
);
