import { Repository } from 'typeorm';
import { Link } from './link.entity';
import { LinksService } from './links.service';

describe('LinksService', () => {
  let linksRepository: jest.Mocked<
    Pick<Repository<Link>, 'create' | 'save' | 'findOne' | 'find' | 'remove'>
  >;
  let linksService: LinksService;

  beforeEach(() => {
    linksRepository = {
      create: jest.fn(),
      save: jest.fn(),
      findOne: jest.fn(),
      find: jest.fn(),
      remove: jest.fn(),
    };
    linksService = new LinksService(linksRepository as Repository<Link>);
  });

  it('creates a link owned by the authenticated user', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
    } as Link;
    let createdInput: Partial<Link> | undefined;
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockImplementation((input: Partial<Link>) => {
      createdInput = input;
      return link;
    });
    linksRepository.save.mockResolvedValue(link);

    const result = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
    });

    expect(result).toBe(link);
    expect(createdInput?.userId).toBe('user-id');
    expect(createdInput?.id).toBe(1);
    expect(createdInput?.code).toMatch(/^[a-zA-Z0-9]{16}$/);
    expect(createdInput?.originalUrl).toBe('https://example.com/page');
    expect(createdInput?.expiresAt).toBeNull();
    expect(createdInput?.isActive).toBe(true);
  });

  it('retries when the generated code collides', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'secondCode123456',
    } as Link;
    linksRepository.findOne.mockResolvedValue(null);
    linksRepository.create.mockImplementation(
      (input: Partial<Link>) => input as Link,
    );
    linksRepository.save
      .mockRejectedValueOnce({ code: '23505' })
      .mockResolvedValueOnce(link);

    const result = await linksService.create('user-id', {
      originalUrl: 'https://example.com/page',
    });

    expect(result).toBe(link);
    expect(linksRepository.save).toHaveBeenCalledTimes(2);
  });

  it('lists only links for the requested user', async () => {
    const links = [{ userId: 'user-id', id: 1 } as Link];
    linksRepository.find.mockResolvedValue(links);

    await expect(linksService.findByUserId('user-id')).resolves.toBe(links);
    expect(linksRepository.find).toHaveBeenCalledWith({
      where: { userId: 'user-id' },
      order: { createdAt: 'DESC' },
    });
  });

  it('deactivates an owned link without deleting it', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      isActive: true,
    } as Link;
    linksRepository.findOne.mockResolvedValue(link);
    linksRepository.save.mockResolvedValue(link);

    const result = await linksService.deactivate('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(result).toBe(link);
    expect(link.isActive).toBe(false);
    expect(linksRepository.save).toHaveBeenCalledWith(link);
  });

  it('activates an owned link', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
      isActive: false,
    } as Link;
    linksRepository.findOne.mockResolvedValue(link);
    linksRepository.save.mockResolvedValue(link);

    const result = await linksService.activate('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(result).toBe(link);
    expect(link.isActive).toBe(true);
    expect(linksRepository.save).toHaveBeenCalledWith(link);
  });

  it('permanently deletes an owned link', async () => {
    const link = {
      userId: 'user-id',
      id: 1,
      code: 'a8Kx92B7Lm4Qp9Xz',
    } as Link;
    linksRepository.findOne.mockResolvedValue(link);
    linksRepository.remove.mockResolvedValue(link);

    await linksService.remove('user-id', 'a8Kx92B7Lm4Qp9Xz');

    expect(linksRepository.remove).toHaveBeenCalledWith(link);
  });
});
