-- CreateTable
CREATE TABLE "GreenhouseAccess" (
    "email" TEXT NOT NULL,
    "greenhouseId" TEXT NOT NULL,

    CONSTRAINT "GreenhouseAccess_pkey" PRIMARY KEY ("email","greenhouseId")
);

-- AddForeignKey
ALTER TABLE "GreenhouseAccess" ADD CONSTRAINT "GreenhouseAccess_greenhouseId_fkey" FOREIGN KEY ("greenhouseId") REFERENCES "Greenhouse"("id") ON DELETE CASCADE ON UPDATE CASCADE;
