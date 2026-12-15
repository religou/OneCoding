import json

from . import db
from .security import hash_password

SOC = {
    'NERV': ('10029205', 'Nervous system disorders', '神经系统疾病', 'Nervous'),
    'GASTRO': ('10017947', 'Gastrointestinal disorders', '胃肠系统疾病', 'Gastro'),
    'GENERAL': ('10018065', 'General disorders and administration site conditions', '全身性疾病及给药部位各种反应', 'General'),
    'SKIN': ('10040785', 'Skin and subcutaneous tissue disorders', '皮肤及皮下组织类疾病', 'Skin'),
    'BLOOD': ('10005329', 'Blood and lymphatic system disorders', '血液及淋巴系统疾病', 'Blood'),
    'INFECT': ('10021881', 'Infections and infestations', '感染及侵染类疾病', 'Infections'),
    'RESP': ('10038738', 'Respiratory, thoracic and mediastinal disorders', '呼吸系统、胸及纵隔疾病', 'Resp'),
    'CARDIAC': ('10007541', 'Cardiac disorders', '心脏器官疾病', 'Cardiac'),
    'VASC': ('10047065', 'Vascular disorders', '血管与淋巴管类疾病', 'Vascular'),
    'INVEST': ('10022891', 'Investigations', '各类检查', 'Investigations'),
    'METAB': ('10027433', 'Metabolism and nutrition disorders', '代谢及营养类疾病', 'Metabolism'),
    'MUSC': ('10028395', 'Musculoskeletal and connective tissue disorders', '肌肉骨骼及结缔组织疾病', 'Musculoskeletal'),
    'PSYCH': ('10037175', 'Psychiatric disorders', '精神病类', 'Psychiatric'),
    'HEPATO': ('10019805', 'Hepatobiliary disorders', '肝胆系统疾病', 'Hepatobiliary'),
    'RENAL': ('10038359', 'Renal and urinary disorders', '肾脏及泌尿系统疾病', 'Renal'),
    'NEOPL': ('10029104', 'Neoplasms benign, malignant and unspecified (incl cysts and polyps)', '良性、恶性及性质不明的肿瘤（包括囊状和息肉状）', 'Neoplasms'),
    'INJURY': ('10022117', 'Injury, poisoning and procedural complications', '损伤、中毒及手术并发症', 'Injury'),
}

# llt_name, llt_zh, hlt_name, hlt_zh, hlgt_name, hlgt_zh, soc_key, definition
MEDDRA = [
    ('Headache', '头痛', 'Headaches', '头痛类疾病', 'Headache disorders', '头痛类疾病', 'NERV', 'Pain in the head.'),
    ('Nausea', '恶心', 'Nausea and vomiting symptoms', '恶心和呕吐症状', 'Gastrointestinal signs and symptoms', '胃肠道体征及症状', 'GASTRO', 'A feeling of sickness with an inclination to vomit.'),
    ('Vomiting', '呕吐', 'Nausea and vomiting symptoms', '恶心和呕吐症状', 'Gastrointestinal signs and symptoms', '胃肠道体征及症状', 'GASTRO', 'The ejection of stomach contents through the mouth.'),
    ('Diarrhoea', '腹泻', 'Diarrhoea conditions', '腹泻类疾病', 'Gastrointestinal signs and symptoms', '胃肠道体征及症状', 'GASTRO', 'Frequent loose or liquid bowel movements.'),
    ('Fatigue', '乏力', 'Asthenic conditions', '虚弱状态', 'General system disorders NEC', '全身系统疾病（不另分类）', 'GENERAL', 'A state of persistent tiredness or weakness.'),
    ('Pyrexia', '发热', 'Body temperature conditions', '体温调节障碍', 'General system disorders NEC', '全身系统疾病（不另分类）', 'GENERAL', 'Elevated body temperature.'),
    ('Rash', '皮疹', 'Rashes, eruptions and exanthems NEC', '皮疹、发疹及疹病（不另分类）', 'Epidermal and dermal conditions', '表皮和真皮疾病', 'SKIN', 'A widespread eruption of skin lesions.'),
    ('Pruritus', '瘙痒', 'Pruritus NEC', '瘙痒（不另分类）', 'Epidermal and dermal conditions', '表皮和真皮疾病', 'SKIN', 'An itching sensation.'),
    ('Anaemia', '贫血', 'Anaemias NEC', '贫血（不另分类）', 'Haematological disorders NEC', '血液系统疾病（不另分类）', 'BLOOD', 'A reduction in red blood cells or haemoglobin.'),
    ('Neutropenia', '中性粒细胞减少症', 'Neutropenias', '中性粒细胞减少症', 'Leukopenias', '白细胞减少症', 'BLOOD', 'Abnormally low number of neutrophils.'),
    ('Thrombocytopenia', '血小板减少症', 'Thrombocytopenias', '血小板减少症', 'Platelet disorders', '血小板疾病', 'BLOOD', 'Abnormally low platelet count.'),
    ('Leukopenia', '白细胞减少症', 'Leukopenias', '白细胞减少症', 'Haematological disorders NEC', '血液系统疾病（不另分类）', 'BLOOD', 'Abnormally low white blood cell count.'),
    ('Pneumonia', '肺炎', 'Pneumonias', '肺炎', 'Infections and infestations', '感染及侵染类疾病', 'INFECT', 'Inflammation of the lung parenchyma, usually due to infection.'),
    ('Upper respiratory tract infection', '上呼吸道感染', 'Upper respiratory tract infections', '上呼吸道感染', 'Infections and infestations', '感染及侵染类疾病', 'INFECT', 'Infection of the upper respiratory tract.'),
    ('Cough', '咳嗽', 'Coughing and associated symptoms', '咳嗽及相关症状', 'Respiratory signs and symptoms', '呼吸系统体征和症状', 'RESP', 'A sudden noisy expulsion of air from the lungs.'),
    ('Dyspnoea', '呼吸困难', 'Respiratory dysfunctions NEC', '呼吸功能障碍（不另分类）', 'Respiratory signs and symptoms', '呼吸系统体征和症状', 'RESP', 'Difficulty in breathing.'),
    ('Chest pain', '胸痛', 'Chest pain NEC', '胸痛（不另分类）', 'Cardiac signs and symptoms NEC', '心脏体征及症状（不另分类）', 'CARDIAC', 'Pain felt in the chest.'),
    ('Hypertension', '高血压', 'Hypertensive disorders', '高血压性疾病', 'Vascular hypertensive disorders', '血管高血压性疾病', 'VASC', 'Persistently elevated arterial blood pressure.'),
    ('Hypotension', '低血压', 'Hypotensive disorders', '低血压性疾病', 'Vascular disorders NEC', '血管疾病（不另分类）', 'VASC', 'Abnormally low blood pressure.'),
    ('Dizziness', '头晕', 'Dizziness, vertigo and balance disorders', '头晕、眩晕及平衡障碍', 'Neurological disorders NEC', '神经系统疾病（不另分类）', 'NERV', 'A sensation of lightheadedness or unsteadiness.'),
    ('Insomnia', '失眠', 'Sleep disorders and disturbances', '睡眠障碍及睡眠紊乱', 'Psychiatric disorders NEC', '精神病类疾病（不另分类）', 'PSYCH', 'Difficulty initiating or maintaining sleep.'),
    ('Decreased appetite', '食欲下降', 'Appetite disorders', '食欲障碍', 'Eating disorders and disturbances', '进食障碍及紊乱', 'METAB', 'Reduced desire to eat.'),
    ('Alopecia', '脱发', 'Alopecias', '脱发', 'Hair and hair follicle disorders', '毛发和毛囊疾病', 'SKIN', 'Loss of hair from the scalp or body.'),
    ('Peripheral neuropathy', '周围神经病变', 'Peripheral neuropathies', '周围神经病变', 'Neurological disorders NEC', '神经系统疾病（不另分类）', 'NERV', 'Dysfunction of peripheral nerves.'),
    ('Dysgeusia', '味觉障碍', 'Dysgeusia', '味觉障碍', 'Taste disorders', '味觉障碍', 'NERV', 'Distorted sense of taste.'),
    ('Stomatitis', '口腔炎', 'Stomatitis', '口腔炎', 'Oral mucosal conditions', '口腔黏膜疾病', 'GASTRO', 'Inflammation of the oral mucosa.'),
    ('Abdominal pain', '腹痛', 'Abdominal pain and related symptoms', '腹痛及相关症状', 'Gastrointestinal signs and symptoms', '胃肠道体征及症状', 'GASTRO', 'Pain located in the abdomen.'),
    ('Constipation', '便秘', 'Constipation conditions', '便秘类疾病', 'Gastrointestinal signs and symptoms', '胃肠道体征及症状', 'GASTRO', 'Infrequent or difficult bowel movements.'),
    ('Alanine aminotransferase increased', '丙氨酸氨基转移酶升高', 'Liver function analyses', '肝功能分析', 'Investigations', '各类检查', 'INVEST', 'Elevated serum ALT.'),
    ('Aspartate aminotransferase increased', '天冬氨酸氨基转移酶升高', 'Liver function analyses', '肝功能分析', 'Investigations', '各类检查', 'INVEST', 'Elevated serum AST.'),
    ('Blood creatinine increased', '血肌酐升高', 'Renal function analyses', '肾功能分析', 'Investigations', '各类检查', 'INVEST', 'Elevated serum creatinine.'),
    ('Infusion related reaction', '输注相关反应', 'Infusion site reactions', '输注部位反应', 'Administration site conditions', '给药部位各种反应', 'GENERAL', 'Reaction occurring during or shortly after infusion.'),
    ('Deep vein thrombosis', '深静脉血栓形成', 'Venous thromboses', '静脉血栓形成', 'Embolism and thrombosis', '栓塞及血栓', 'VASC', 'Thrombus formation in a deep vein.'),
    ('Pulmonary embolism', '肺栓塞', 'Pulmonary thromboses', '肺血栓形成', 'Embolism and thrombosis', '栓塞及血栓', 'RESP', 'Obstruction of pulmonary arteries by thrombus.'),
    ('Febrile neutropenia', '发热性中性粒细胞减少症', 'Febrile neutropenia', '发热性中性粒细胞减少症', 'Leukopenias', '白细胞减少症', 'BLOOD', 'Fever associated with neutropenia.'),
    ('Type 2 diabetes mellitus', '2型糖尿病', 'Diabetes mellitus (incl subtypes)', '糖尿病（包括亚型）', 'Glucose metabolism disorders', '糖代谢异常', 'METAB', 'A chronic disorder characterised by insulin resistance and hyperglycaemia.'),
    ('Asthma', '哮喘', 'Asthma and bronchospastic conditions', '哮喘及支气管痉挛性疾病', 'Bronchial disorders', '支气管疾病', 'RESP', 'Chronic airway inflammation with reversible airflow obstruction.'),
    ('Chronic obstructive pulmonary disease', '慢性阻塞性肺疾病', 'Chronic obstructive pulmonary disease', '慢性阻塞性肺疾病', 'Bronchial disorders', '支气管疾病', 'RESP', 'Persistent airflow limitation that is progressive.'),
    ('Coronary artery disease', '冠心病', 'Ischaemic coronary artery disorders', '缺血性冠状动脉疾病', 'Coronary artery disorders', '冠状动脉疾病', 'CARDIAC', 'Narrowing of coronary arteries with reduced myocardial blood flow.'),
    ('Hepatic function abnormal', '肝功能异常', 'Hepatic function analyses', '肝功能分析', 'Liver and biliary tract disorders', '肝脏及胆道疾病', 'HEPATO', 'Abnormal liver function test results.'),
    ('Chronic kidney disease', '慢性肾脏病', 'Renal failure and impairment', '肾衰竭及肾功能损害', 'Renal disorders NEC', '肾脏疾病（不另分类）', 'RENAL', 'Long-standing kidney damage with reduced function.'),
    ('Atrial fibrillation', '心房颤动', 'Atrial arrhythmias', '房性心律失常', 'Cardiac arrhythmias', '心律失常', 'CARDIAC', 'Irregular, rapid atrial rhythm.'),
    ('Gastritis', '胃炎', 'Gastritis', '胃炎', 'Gastrointestinal inflammatory disorders', '胃肠道炎症性疾病', 'GASTRO', 'Inflammation of the gastric mucosa.'),
    ('Migraine', '偏头痛', 'Migraine headaches', '偏头痛', 'Headache disorders', '头痛类疾病', 'NERV', 'Recurrent throbbing headache, often unilateral.'),
    ('Non-small cell lung cancer', '非小细胞肺癌', 'Non-small cell lung neoplasms', '非小细胞肺癌', 'Lung neoplasms', '肺肿瘤', 'NEOPL', 'A group of lung epithelial malignancies.'),
    ('Breast cancer', '乳腺癌', 'Breast neoplasms', '乳腺肿瘤', 'Breast neoplasms', '乳腺肿瘤', 'NEOPL', 'Malignant neoplasm of the breast.'),
    ('Pain', '疼痛', 'Pain and discomfort NEC', '疼痛及不适（不另分类）', 'General system disorders NEC', '全身系统疾病（不另分类）', 'GENERAL', 'Unpleasant sensory or emotional experience.'),
    ('Infection', '感染', 'Infections and infestations NEC', '感染及侵染类疾病（不另分类）', 'Infections and infestations', '感染及侵染类疾病', 'INFECT', 'Invasion of tissue by pathogenic microorganisms.'),
    ('Diabetes mellitus', '糖尿病', 'Diabetes mellitus (incl subtypes)', '糖尿病（包括亚型）', 'Glucose metabolism disorders', '糖代谢异常', 'METAB', 'A group of metabolic disorders characterised by hyperglycaemia.'),
    ('Prophylaxis', '预防', 'Procedural and preventive measures', '操作及预防措施', 'General system disorders NEC', '全身系统疾病（不另分类）', 'GENERAL', 'Preventive treatment or measure.'),
    ('Palpitations', '心悸', 'Palpitations', '心悸', 'Cardiac signs and symptoms NEC', '心脏体征及症状（不另分类）', 'CARDIAC', 'Awareness of an irregular or rapid heartbeat.'),
]

# name, zh, ingredient, ingredient_zh, atc_code, atc_name, form, form_zh, route, route_zh, specification, aliases
WHO_DRUG = [
    ('Paracetamol', '对乙酰氨基酚', 'Paracetamol', '对乙酰氨基酚', 'N02BE01', 'paracetamol', 'Tablet', '片剂', 'Oral', '口服', '500 mg', ['泰诺林']),
    ('Ibuprofen', '布洛芬', 'Ibuprofen', '布洛芬', 'M01AE01', 'ibuprofen', 'Capsule', '胶囊剂', 'Oral', '口服', '300 mg', ['芬必得']),
    ('Aspirin', '阿司匹林', 'Acetylsalicylic acid', '乙酰水杨酸', 'N02BA01', 'acetylsalicylic acid', 'Tablet', '片剂', 'Oral', '口服', '100 mg', []),
    ('Amoxicillin', '阿莫西林', 'Amoxicillin', '阿莫西林', 'J01CA04', 'amoxicillin', 'Capsule', '胶囊剂', 'Oral', '口服', '500 mg', []),
    ('Azithromycin', '阿奇霉素', 'Azithromycin', '阿奇霉素', 'J01FA10', 'azithromycin', 'Tablet', '片剂', 'Oral', '口服', '250 mg', []),
    ('Ceftriaxone', '头孢曲松', 'Ceftriaxone', '头孢曲松', 'J01DD04', 'ceftriaxone', 'Powder for injection', '注射用粉末', 'Intravenous', '静脉给药', '1 g', []),
    ('Levofloxacin', '左氧氟沙星', 'Levofloxacin', '左氧氟沙星', 'J01MA12', 'levofloxacin', 'Tablet', '片剂', 'Oral', '口服', '500 mg', []),
    ('Omeprazole', '奥美拉唑', 'Omeprazole', '奥美拉唑', 'A02BC01', 'omeprazole', 'Capsule', '胶囊剂', 'Oral', '口服', '20 mg', []),
    ('Metformin', '二甲双胍', 'Metformin', '二甲双胍', 'A10BA02', 'metformin', 'Tablet', '片剂', 'Oral', '口服', '500 mg', ['格华止']),
    ('Insulin glargine', '甘精胰岛素', 'Insulin glargine', '甘精胰岛素', 'A10AE04', 'insulin glargine', 'Solution for injection', '注射剂', 'Subcutaneous', '皮下给药', '100 U/mL', []),
    ('Amlodipine', '氨氯地平', 'Amlodipine', '氨氯地平', 'C08CA01', 'amlodipine', 'Tablet', '片剂', 'Oral', '口服', '5 mg', ['络活喜']),
    ('Losartan', '氯沙坦', 'Losartan', '氯沙坦', 'C09CA01', 'losartan', 'Tablet', '片剂', 'Oral', '口服', '50 mg', []),
    ('Metoprolol', '美托洛尔', 'Metoprolol', '美托洛尔', 'C07AB02', 'metoprolol', 'Tablet', '片剂', 'Oral', '口服', '25 mg', []),
    ('Atorvastatin', '阿托伐他汀', 'Atorvastatin', '阿托伐他汀', 'C10AA05', 'atorvastatin', 'Tablet', '片剂', 'Oral', '口服', '20 mg', []),
    ('Furosemide', '呋塞米', 'Furosemide', '呋塞米', 'C03CA01', 'furosemide', 'Tablet', '片剂', 'Oral', '口服', '20 mg', []),
    ('Spironolactone', '螺内酯', 'Spironolactone', '螺内酯', 'C03DA01', 'spironolactone', 'Tablet', '片剂', 'Oral', '口服', '20 mg', []),
    ('Warfarin', '华法林', 'Warfarin', '华法林', 'B01AA03', 'warfarin', 'Tablet', '片剂', 'Oral', '口服', '3 mg', []),
    ('Rivaroxaban', '利伐沙班', 'Rivaroxaban', '利伐沙班', 'B01AF01', 'rivaroxaban', 'Tablet', '片剂', 'Oral', '口服', '10 mg', []),
    ('Enoxaparin', '依诺肝素', 'Enoxaparin', '依诺肝素', 'B01AB05', 'enoxaparin', 'Solution for injection', '注射剂', 'Subcutaneous', '皮下给药', '4000 IU', []),
    ('Morphine', '吗啡', 'Morphine', '吗啡', 'N02AA01', 'morphine', 'Tablet', '片剂', 'Oral', '口服', '10 mg', []),
    ('Tramadol', '曲马多', 'Tramadol', '曲马多', 'N02AX02', 'tramadol', 'Capsule', '胶囊剂', 'Oral', '口服', '50 mg', []),
    ('Ondansetron', '昂丹司琼', 'Ondansetron', '昂丹司琼', 'A04AA01', 'ondansetron', 'Tablet', '片剂', 'Oral', '口服', '8 mg', []),
    ('Dexamethasone', '地塞米松', 'Dexamethasone', '地塞米松', 'H02AB02', 'dexamethasone', 'Tablet', '片剂', 'Oral', '口服', '0.75 mg', []),
    ('Prednisone', '泼尼松', 'Prednisone', '泼尼松', 'H02AB07', 'prednisone', 'Tablet', '片剂', 'Oral', '口服', '5 mg', []),
    ('Oseltamivir', '奥司他韦', 'Oseltamivir', '奥司他韦', 'J05AH02', 'oseltamivir', 'Capsule', '胶囊剂', 'Oral', '口服', '75 mg', []),
    ('Amoxicillin and enzyme inhibitor', '阿莫西林复方', 'Amoxicillin and clavulanate', '阿莫西林克拉维酸', 'J01CR02', 'amoxicillin and enzyme inhibitor', 'Tablet', '片剂', 'Oral', '口服', '500 mg/125 mg', []),
    ('Compound herbal preparation', '复方草药制剂', 'Herbal extracts', '草药提取物', None, None, 'Granules', '颗粒剂', 'Oral', '口服', '10 g', []),
]

ATC_L1 = {
    'A': 'ALIMENTARY TRACT AND METABOLISM',
    'B': 'BLOOD AND BLOOD FORMING ORGANS',
    'C': 'CARDIOVASCULAR SYSTEM',
    'H': 'SYSTEMIC HORMONAL PREPARATIONS, EXCL. SEX HORMONES AND INSULINS',
    'J': 'ANTIINFECTIVES FOR SYSTEMIC USE',
    'M': 'MUSCULO-SKELETAL SYSTEM',
    'N': 'NERVOUS SYSTEM',
    'R': 'RESPIRATORY SYSTEM',
}


def atc_levels(code, name):
    if not code:
        return []
    l1 = code[0] if code else ''
    return [
        {'level': 1, 'code': l1, 'name': ATC_L1.get(l1, l1)},
        {'level': 2, 'code': code[:3], 'name': code[:3]},
        {'level': 3, 'code': code[:4], 'name': code[:4]},
        {'level': 4, 'code': code[:5], 'name': code[:5]},
        {'level': 5, 'code': code, 'name': name},
    ]


def _j(value):
    return json.dumps(value, ensure_ascii=False)


def seed_if_empty():
    existing = db.query_one('SELECT COUNT(*) AS c FROM users')
    if existing and existing['c'] > 0:
        return False

    with db.tx():
        ts = db.now()
        tenant_id = db.execute('INSERT INTO tenants (name, created_at) VALUES (%s, %s)', ('康明临床研究（演示租户）', ts))

        users = [
            ('admin', 'admin123', '系统管理员', 'admin'),
            ('manager', 'manager123', '研究管理员 林静', 'study_manager'),
            ('coder1', 'coder123', '编码员 张敏', 'coder'),
            ('reviewer1', 'reviewer123', '复核员 李强', 'reviewer'),
            ('medical1', 'medical123', '医学审核 陈医生', 'medical_reviewer'),
            ('sponsor1', 'sponsor123', '申办方审批 王总监', 'sponsor_approver'),
            ('readonly', 'readonly123', '稽查员（只读）', 'read_only'),
        ]
        user_ids = {}
        for username, password, display_name, role in users:
            user_ids[username] = db.execute(
                'INSERT INTO users (tenant_id, username, password_hash, display_name, role, created_at) '
                'VALUES (%s, %s, %s, %s, %s, %s)',
                (tenant_id, username, hash_password(password), display_name, role, ts),
            )

        meddra_dict_id = db.execute(
            "INSERT INTO dictionaries (tenant_id, type, version, language, name, source, created_by, is_demo, created_at) "
            "VALUES (%s, 'meddra', '28.0', 'zh+en', 'MedDRA 28.0（演示数据）', 'demo-seed', %s, 1, %s)",
            (tenant_id, user_ids['admin'], ts),
        )
        whodrug_dict_id = db.execute(
            "INSERT INTO dictionaries (tenant_id, type, version, language, name, source, created_by, is_demo, created_at) "
            "VALUES (%s, 'whodrug', '2026 Mar B3/C3', 'zh+en', 'WHODrug Global 2026 Mar（演示数据）', 'demo-seed', %s, 1, %s)",
            (tenant_id, user_ids['admin'], ts),
        )

        pt_codes = {}
        hlt_codes = {}
        hlgt_codes = {}
        name_to_llt = {}
        seq = 10000000
        for (llt_name, llt_zh, hlt_name, hlt_zh, hlgt_name, hlgt_zh, soc_key, definition) in MEDDRA:
            soc = SOC[soc_key]
            seq += 1
            llt_code = str(seq)
            if llt_name not in pt_codes:
                pt_codes[llt_name] = str(20000000 + len(pt_codes) + 1)
            if hlt_name not in hlt_codes:
                hlt_codes[hlt_name] = str(30000000 + len(hlt_codes) + 1)
            if hlgt_name not in hlgt_codes:
                hlgt_codes[hlgt_name] = str(40000000 + len(hlgt_codes) + 1)
            name_to_llt[llt_name] = llt_code
            path = [{
                'socCode': soc[0], 'socName': soc[1], 'socNameZh': soc[2], 'socAbbrev': soc[3], 'primary': True,
                'hltCode': hlt_codes[hlt_name], 'hltName': hlt_name, 'hltNameZh': hlt_zh,
                'hlgtCode': hlgt_codes[hlgt_name], 'hlgtName': hlgt_name, 'hlgtNameZh': hlgt_zh,
            }]
            db.execute(
                """
                INSERT INTO meddra_terms (dict_id, llt_code, llt_name, llt_name_zh, llt_currency, pt_code, pt_name,
                  pt_name_zh, pt_definition, hlt_code, hlt_name, hlt_name_zh, hlgt_code, hlgt_name, hlgt_name_zh,
                  primary_soc_code, primary_soc_name, primary_soc_name_zh, soc_abbrev, soc_paths_json)
                VALUES (%s, %s, %s, %s, 1, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    meddra_dict_id, llt_code, llt_name, llt_zh, pt_codes[llt_name], llt_name, llt_zh, definition,
                    hlt_codes[hlt_name], hlt_name, hlt_zh, hlgt_codes[hlgt_name], hlgt_name, hlgt_zh,
                    soc[0], soc[1], soc[2], soc[3], _j(path),
                ),
            )

        # 非现行 LLT：演示历史编码与现行性校验
        seq += 1
        cephalea_code = str(seq)
        db.execute(
            """
            INSERT INTO meddra_terms (dict_id, llt_code, llt_name, llt_name_zh, llt_currency, pt_code, pt_name,
              pt_name_zh, pt_definition, hlt_code, hlt_name, hlt_name_zh, hlgt_code, hlgt_name, hlgt_name_zh,
              primary_soc_code, primary_soc_name, primary_soc_name_zh, soc_abbrev, soc_paths_json)
            VALUES (%s, %s, 'Cephalea', '头痛（旧称）', 0, %s, 'Headache', '头痛', %s, %s, 'Headaches', '头痛类疾病',
              %s, 'Headache disorders', '头痛类疾病', %s, %s, %s, %s, %s)
            """,
            (
                meddra_dict_id, cephalea_code, pt_codes['Headache'],
                'Non-current term retained for historical coding only.',
                hlt_codes['Headaches'], hlgt_codes['Headache disorders'],
                SOC['NERV'][0], SOC['NERV'][1], SOC['NERV'][2], SOC['NERV'][3],
                _j([{
                    'socCode': SOC['NERV'][0], 'socName': SOC['NERV'][1], 'socNameZh': SOC['NERV'][2],
                    'socAbbrev': SOC['NERV'][3], 'primary': True,
                }]),
            ),
        )
        name_to_llt['Cephalea'] = cephalea_code

        for idx, row in enumerate(WHO_DRUG):
            (name, zh, ingredient, ing_zh, atc_code, atc_name, form, form_zh, route, route_zh, spec, aliases) = row
            drug_code = f'W{100001 + idx}'
            mpid = f'MP{100001 + idx}'
            db.execute(
                """
                INSERT INTO whodrug_drugs (dict_id, drug_code, mpid, drug_name, drug_name_zh, ingredient, ingredient_zh,
                  atc_code, atc_name, atc_levels_json, dosage_form, dosage_form_zh, route, route_zh, specification,
                  company, country, herb_flag)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'Demo Pharma', 'CN', %s)
                """,
                (
                    whodrug_dict_id, drug_code, mpid, name, zh, ingredient, ing_zh, atc_code, atc_name,
                    _j(atc_levels(atc_code, atc_name)), form, form_zh, route, route_zh, spec, 0 if atc_code else 1,
                ),
            )
            for alias in aliases or []:
                db.execute(
                    """
                    INSERT INTO synonyms (tenant_id, scope_type, study_id, source_text, normalized_text, dict_type,
                      target_code, target_name, language, status, version, created_by, approved_by, created_at,
                      approved_at, reason)
                    VALUES (%s, 'global', NULL, %s, %s, 'whodrug', %s, %s, 'zh', 'active', 1, %s, %s, %s, %s, %s)
                    """,
                    (tenant_id, alias, alias.lower(), drug_code, name, user_ids['manager'], user_ids['admin'], ts, ts, '演示种子数据'),
                )

        db.execute(
            'INSERT INTO smqs (dict_id, code, name, name_zh, pt_codes_json) VALUES (%s, %s, %s, %s, %s)',
            (
                meddra_dict_id, 'SMQ-DEMO-HEP', 'Drug-related hepatic disorders (Demo)', '药物相关肝脏疾病（演示）',
                _j([pt_codes[n] for n in ['Alanine aminotransferase increased', 'Aspartate aminotransferase increased', 'Hepatic function abnormal']]),
            ),
        )
        db.execute(
            'INSERT INTO smqs (dict_id, code, name, name_zh, pt_codes_json) VALUES (%s, %s, %s, %s, %s)',
            (
                meddra_dict_id, 'SMQ-DEMO-SKIN', 'Severe cutaneous adverse reactions (Demo)', '严重皮肤不良反应（演示）',
                _j([pt_codes[n] for n in ['Rash', 'Pruritus', 'Stomatitis']]),
            ),
        )

        study1 = db.execute(
            """
            INSERT INTO studies (tenant_id, code, name, sponsor, meddra_dict_id, whodrug_dict_id, review_level,
              status, ai_mode, created_by, created_at)
            VALUES (%s, 'ONC-301', 'ONC-301 晚期非小细胞肺癌 III 期研究', '康明生物', %s, %s, 'coder_reviewer',
              'active', 'suggestion', %s, %s)
            """,
            (tenant_id, meddra_dict_id, whodrug_dict_id, user_ids['manager'], ts),
        )
        study2 = db.execute(
            """
            INSERT INTO studies (tenant_id, code, name, sponsor, meddra_dict_id, whodrug_dict_id, review_level,
              status, ai_mode, created_by, created_at)
            VALUES (%s, 'CARD-202', 'CARD-202 心血管事件预防 II 期研究', '康明生物', %s, %s, 'coder_reviewer_medical',
              'active', 'suggestion', %s, %s)
            """,
            (tenant_id, meddra_dict_id, whodrug_dict_id, user_ids['manager'], ts),
        )

        med_synonyms = [
            ('头痛', 'Headache'), ('头疼', 'Headache'), ('发烧', 'Pyrexia'), ('拉肚子', 'Diarrhoea'),
            ('咳嗽', 'Cough'), ('呼吸困难', 'Dyspnoea'), ('肺炎', 'Pneumonia'), ('皮疹', 'Rash'),
            ('乏力', 'Fatigue'), ('恶心', 'Nausea'), ('呕吐', 'Vomiting'), ('胸痛', 'Chest pain'),
            ('贫血', 'Anaemia'), ('失眠', 'Insomnia'), ('高血压', 'Hypertension'), ('2型糖尿病', 'Type 2 diabetes mellitus'),
            ('哮喘', 'Asthma'), ('头晕', 'Dizziness'), ('心悸', 'Palpitations'), ('便秘', 'Constipation'),
        ]
        for source, target in med_synonyms:
            code = name_to_llt.get(target)
            if code:
                db.execute(
                    """
                    INSERT INTO synonyms (tenant_id, scope_type, study_id, source_text, normalized_text, dict_type,
                      target_code, target_name, language, status, version, created_by, approved_by, created_at,
                      approved_at, reason)
                    VALUES (%s, 'global', NULL, %s, %s, 'meddra', %s, %s, 'zh', 'active', 1, %s, %s, %s, %s, '演示种子数据')
                    """,
                    (tenant_id, source, source.lower(), code, target, user_ids['manager'], user_ids['admin'], ts, ts),
                )
        db.execute(
            """
            INSERT INTO synonyms (tenant_id, scope_type, study_id, source_text, normalized_text, dict_type,
              target_code, target_name, language, status, version, created_by, approved_by, created_at,
              approved_at, reason)
            VALUES (%s, 'study', %s, '头疼', '头疼', 'meddra', %s, 'Headache', 'zh', 'active', 1, %s, %s, %s, %s, '研究级同义词演示')
            """,
            (tenant_id, study1, name_to_llt['Headache'], user_ids['manager'], user_ids['admin'], ts, ts),
        )

        terms1 = [
            ('AE-001', 'AE', '头痛', {'sae': False, 'severity': '轻度'}),
            ('AE-002', 'AE', '头疼伴恶心', {'sae': True, 'severity': '重度'}),
            ('AE-003', 'AE', '发烧', {'sae': False, 'severity': '中度'}),
            ('AE-004', 'AE', '咳嗽', {'sae': False, 'severity': '轻度'}),
            ('AE-005', 'AE', '呼吸困难', {'sae': True, 'severity': '重度'}),
            ('AE-006', 'AE', '肺炎', {'sae': True, 'severity': '重度'}),
            ('AE-007', 'AE', '皮疹', {'sae': False, 'severity': '轻度'}),
            ('AE-008', 'AE', '乏力', {'sae': False, 'severity': '中度'}),
            ('AE-009', 'AE', '恶心、呕吐', {'sae': False, 'severity': '中度'}),
            ('AE-010', 'AE', '胸痛', {'sae': True, 'severity': '中度'}),
            ('CM-001', 'CM', '泰诺林', {'route': '口服', 'indication': '发热'}),
            ('CM-002', 'CM', '芬必得', {'route': '口服', 'indication': '疼痛'}),
            ('CM-003', 'CM', '连花清瘟胶囊', {'route': '口服', 'indication': '上呼吸道感染'}),
            ('CM-004', 'CM', '络活喜', {'route': '口服', 'indication': '高血压'}),
            ('CM-005', 'CM', '阿司匹林', {'route': '口服', 'indication': '预防'}),
            ('CMI-001', 'CM_INDICATION', '非小细胞肺癌', {'related_cm': 'CM-001'}),
            ('CMI-002', 'CM_INDICATION', '乳腺癌', {'related_cm': 'CM-002'}),
            ('MH-001', 'MH', '2型糖尿病', {'ongoing': True}),
            ('MH-002', 'MH', '高血压', {'ongoing': True}),
            ('MH-003', 'MH', '哮喘', {'ongoing': False}),
        ]
        for key, form, verbatim, ctx in terms1:
            db.execute(
                """
                INSERT INTO terms (tenant_id, study_id, form, record_key, verbatim, normalized, context_json,
                  status, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending', %s, %s)
                """,
                (tenant_id, study1, form, key, verbatim, verbatim.lower(), _j(ctx), ts, ts),
            )
        terms2 = [
            ('AE-201', 'AE', '头痛', {'sae': False, 'severity': '轻度'}),
            ('AE-202', 'AE', '恶心', {'sae': False, 'severity': '轻度'}),
            ('CM-201', 'CM', '络活喜', {'route': '口服', 'indication': '高血压'}),
            ('MH-201', 'MH', '高血压', {'ongoing': True}),
            ('CMI-201', 'CM_INDICATION', '高血压', {'related_cm': 'CM-201'}),
        ]
        for key, form, verbatim, ctx in terms2:
            db.execute(
                """
                INSERT INTO terms (tenant_id, study_id, form, record_key, verbatim, normalized, context_json,
                  status, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'pending', %s, %s)
                """,
                (tenant_id, study2, form, key, verbatim, verbatim.lower(), _j(ctx), ts, ts),
            )

        db.execute('INSERT INTO settings (setting_key, value) VALUES (%s, %s)', ('prompt_version', 'pc-2026.12'))
        db.execute('INSERT INTO settings (setting_key, value) VALUES (%s, %s)', ('cached_synonym_version', '2026.12.14-1'))

    return True
