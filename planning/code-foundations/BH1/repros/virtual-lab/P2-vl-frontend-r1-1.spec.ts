import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AdminService } from '../app/services/admin.service';
import { adminRow, settle } from '../app/pages/admin/admin-testing';
import { ScenarioPublishComponent } from '../app/pages/admin/scenario-publish/scenario-publish.component';

describe('bughunt approve versionId', () => {
  it('approve posts the reviewed versionId', async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(AdminService).setToken('code');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ScenarioPublishComponent);
    fixture.componentRef.setInput('scenario', adminRow('alpha', { status: 'review', currentVersion: { id: 7 } as any }));
    fixture.componentRef.setInput('role', 'moderator');
    fixture.detectChanges();
    http.expectOne('/api/scenarios/alpha/history').flush([]);
    await settle(fixture);
    fixture.nativeElement.querySelector('[data-action="approve"]').click();
    const req = http.expectOne('/api/scenarios/alpha/approve');
    expect(req.request.body).toEqual({ versionId: 7 });
  });
});
