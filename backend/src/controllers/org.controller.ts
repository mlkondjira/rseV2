import { asyncHandler } from '../utils/asyncHandler';
import { createDepartment as createDeptService, getOrg } from '../services/org.service';

export const org = asyncHandler(async (req, res) => {
  res.json(await getOrg(req.auth!));
});

export const createDepartment = asyncHandler(async (req, res) => {
  const { storeId, name } = req.body;
  const result = await createDeptService(req.auth!, { storeId, name });
  res.status(201).json(result);
});
