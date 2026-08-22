import 'dotenv/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import { Link } from '../links/link.entity';
import { User } from '../users/user.entity';

export const databaseOptions: DataSourceOptions = {
  type: 'postgres',
  host: process.env.DATABASE_HOST ?? 'localhost',
  port: Number(process.env.DATABASE_PORT ?? 5432),
  username: process.env.DATABASE_USER ?? 'postgres',
  password: process.env.DATABASE_PASSWORD ?? 'postgres',
  database: process.env.DATABASE_NAME ?? 'url_shortener',
  entities: [User, Link],
  migrations: [__dirname + '/migrations/*{.ts,.js}'],
  synchronize: false,
};

export default new DataSource(databaseOptions);
