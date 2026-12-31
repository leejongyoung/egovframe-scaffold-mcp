from html.parser import HTMLParser
from http.client import HTTPConnection
from urllib.parse import urlencode, urlsplit


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.rows = []
        self.inputs = {}
        self.cell = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self.row = []
        elif tag == 'td':
            self.cell = ''
        elif tag == 'input':
            values = dict(attrs)
            self.inputs[values.get('name')] = values.get('value')

    def handle_data(self, data):
        if self.cell is not None:
            self.cell += data

    def handle_endtag(self, tag):
        if tag == 'td':
            self.row.append(self.cell.strip())
            self.cell = None
        elif tag == 'tr' and self.row:
            self.rows.append(self.row)


def request(entity, action=None, **fields):
    conn = HTTPConnection('127.0.0.1', 8080, timeout=20)
    listing = f'/{entity}/{entity}List.do'
    if action:
        path = f'/{entity}/{action}.do'
        conn.request('POST', path, urlencode(fields), {'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8'})
    else:
        path = listing + '?' + urlencode(fields)
        conn.request('GET', path)
    response = conn.getresponse()
    text = response.read().decode('utf-8')
    conn.close()
    if action and not action.endswith('View'):
        assert response.status == 302, (path, response.status)
        assert urlsplit(response.getheader('Location')).path == listing
        return
    assert response.status == 200, (path, response.status)
    assert f'<h1>{entity.capitalize()} ' in text, path
    return Page(text)


request('board', 'addBoard', title='첫 게시글')
rows = request('board').rows
assert len(rows) == 1 and rows[0][0].isdigit() and rows[0][1] == '첫 게시글', rows
key = rows[0][0]
assert request('board', 'updateBoardView', boardId=key).inputs['title'] == '첫 게시글'
request('board', 'updateBoard', boardId=key, title='수정한 글')
assert request('board').rows[0][:2] == [key, '수정한 글']
request('board', 'deleteBoard', boardId=key)
assert request('board').rows == []
print('Classic Board: create, detail, update, delete and redirects passed')

request('notice', 'addNotice', subject='주간 공지', amount='1250.35')
request('notice', 'addNotice', subject='일정', writer='운영팀')
rows = request('notice', searchCondition='WRITER', searchKeyword='anon').rows
assert len(rows) == 1 and rows[0][1:4] == ['주간 공지', 'anon, (guest)', '1250.35'], rows
assert request('notice', searchCondition='SUBJECT', searchKeyword='일정').rows[0][2] == '운영팀'
print('Classic Notice: default writer, decimal and filtered results passed')

for key in range(7, 0, -1):
    request('faq', 'addFaq', faqId=key, question=f'설치 {key}')
assert [r[0] for r in request('faq').rows] == ['1', '2', '3', '4', '5']
assert request('faq', pageIndex=2).rows == [['6', '설치 6'], ['7', '설치 7']]
assert request('faq', pageIndex=0, pageUnit=0).rows == [['1', '설치 1']]
assert request('faq', searchKeyword='설치 4').rows == [['4', '설치 4']]
print('Classic Faq: first and last pages, minimum page size and search passed')
