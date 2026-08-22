import { MigrationInterface, QueryRunner } from "typeorm";

export class Migrations1787410151129 implements MigrationInterface {
    name = 'Migrations1787410151129'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "links" DROP CONSTRAINT "UQ_52a3fa2a2c27a987ed58fd2ea42"`);
        await queryRunner.query(`ALTER TABLE "links" DROP COLUMN "code"`);
        await queryRunner.query(`ALTER TABLE "links" ADD "code" character varying(16) NOT NULL`);
        await queryRunner.query(`ALTER TABLE "links" ADD CONSTRAINT "UQ_52a3fa2a2c27a987ed58fd2ea42" UNIQUE ("code")`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "links" DROP CONSTRAINT "UQ_52a3fa2a2c27a987ed58fd2ea42"`);
        await queryRunner.query(`ALTER TABLE "links" DROP COLUMN "code"`);
        await queryRunner.query(`ALTER TABLE "links" ADD "code" character varying(7) NOT NULL`);
        await queryRunner.query(`ALTER TABLE "links" ADD CONSTRAINT "UQ_52a3fa2a2c27a987ed58fd2ea42" UNIQUE ("code")`);
    }

}
