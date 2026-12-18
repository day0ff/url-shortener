import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRedirectClickCounts1797588000000 implements MigrationInterface {
  name = 'AddRedirectClickCounts1797588000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE "links" ADD COLUMN "clickCount" bigint NOT NULL DEFAULT 0',
    );
    await queryRunner.query(
      'CREATE TABLE "redirect_click_checkpoint" ("stream" text PRIMARY KEY, "eventId" text NOT NULL)',
    );
    await queryRunner.query(
      'INSERT INTO "redirect_click_checkpoint" ("stream", "eventId") VALUES ($1, $2)',
      ['redirect:clicks', '0-0'],
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "redirect_click_checkpoint"');
    await queryRunner.query('ALTER TABLE "links" DROP COLUMN "clickCount"');
  }
}
